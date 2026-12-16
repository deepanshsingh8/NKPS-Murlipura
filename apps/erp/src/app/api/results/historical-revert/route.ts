// POST /api/results/historical-revert
//
// Admin-only revert of a results historical-import batch. Mirrors the fees
// revert endpoint with adjusted guards:
//   • Block revert if a finalized marksheet covers any row in the batch. The
//     parent has already seen those marks; silently deleting would corrupt
//     a published artifact.

import { NextRequest, NextResponse } from "next/server";
import { dbErrorResponse } from "@nkps/shared/lib/api-errors";
import { fetchAllRows } from "@nkps/shared/lib/fetch-all-rows";
import { headers } from "next/headers";
import { createAdminClient } from "@nkps/shared/lib/supabase/admin";

export async function POST(req: NextRequest) {
  const headerList = await headers();
  const authHeader = headerList.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { data: profile } = await admin
    .from("profiles")
    .select("role, must_change_password")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (!profile || profile.must_change_password || profile.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden — admin role required to revert imports" },
      { status: 403 }
    );
  }

  let body: { batch_id?: string; confirm_batch_id?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON body" }, { status: 400 });
  }
  const batchId = body.batch_id?.trim();
  const confirmId = body.confirm_batch_id?.trim();
  if (!batchId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) {
    return NextResponse.json({ error: "batch_id must be a UUID" }, { status: 400 });
  }
  if (confirmId !== batchId) {
    return NextResponse.json(
      { error: "confirm_batch_id must match batch_id (type-to-confirm)" },
      { status: 400 }
    );
  }

  // Paged: a batch runs to several thousand marks, and the guards below have
  // to look at all of them.
  const { data: rows, error: rowsErr } = await fetchAllRows((from, to) =>
    admin
      .from("results")
      .select("id, student_id, class_id, exam_type_id, is_published")
      .eq("import_batch_id", batchId)
      .eq("source", "historical_import")
      .order("id")
      .range(from, to)
  );
  if (rowsErr) {
    console.error("[results.historical-revert] read batch:", rowsErr);
    return NextResponse.json({ error: "Could not read the import" }, { status: 500 });
  }
  if (rows.length === 0) {
    return NextResponse.json(
      { error: `No historical-import rows found for batch ${batchId}` },
      { status: 404 }
    );
  }

  // Guard: block if any row in the batch is currently published. Imported rows
  // are written is_published=true but are usually never folded into a
  // marksheet_publication, so the publication guard below misses them — yet
  // students/parents have already seen these marks live on the results page.
  // Require the admin to unpublish first, mirroring the marksheet guard.
  const publishedRows = rows.filter((r) => r.is_published);
  if (publishedRows.length > 0) {
    return NextResponse.json(
      {
        error: `Cannot revert: ${publishedRows.length} result row(s) in this batch are currently published and may have been seen by students/parents. Unpublish them first.`,
        published_row_count: publishedRows.length,
      },
      { status: 409 }
    );
  }

  // Guard: block if a finalized marksheet covers any of these marks — the
  // exam's own marksheet, or the year-final of the class they sit in.
  const classIds = [...new Set(rows.map((r) => r.class_id as string))];
  const inBatch = new Set(rows.map((r) => `${r.student_id}|${r.exam_type_id}`));
  const studentsInBatch = new Set(rows.map((r) => `${r.student_id}|${r.class_id}`));
  const { data: sheets, error: sheetsErr } = await fetchAllRows((from, to) =>
    admin
      .from("marksheet_publications")
      .select("id, student_id, class_id, exam_type_id, kind")
      .in("class_id", classIds)
      .is("unpublished_at", null)
      .order("id")
      .range(from, to)
  );
  if (sheetsErr) {
    console.error("[results.historical-revert] marksheets:", sheetsErr);
    return NextResponse.json(
      { error: "Could not check for finalized marksheets. Nothing was removed." },
      { status: 500 }
    );
  }
  const publishedCount = sheets.filter((p) =>
    p.kind === "year_final"
      ? studentsInBatch.has(`${p.student_id}|${p.class_id}`)
      : inBatch.has(`${p.student_id}|${p.exam_type_id}`)
  ).length;
  if (publishedCount > 0) {
    return NextResponse.json(
      {
        error: `Cannot revert: ${publishedCount} marksheet publication(s) reference results in this batch. Unpublish them first.`,
        publication_count: publishedCount,
      },
      { status: 409 }
    );
  }

  const { error: delErr, count } = await admin
    .from("results")
    .delete({ count: "exact" })
    .eq("import_batch_id", batchId)
    .eq("source", "historical_import");
  if (delErr) {
    return dbErrorResponse(delErr, "results/historical-revert delete results");
  }

  // The importer also materializes enrollment rows for the imported session.
  // Both filters matter: import_batch_id scopes to this batch, and the source
  // check guarantees we can never delete an enrollment the school created
  // itself, even if a batch id were somehow reused.
  const { error: enrollDelErr, count: enrollDeleted } = await admin
    .from("student_enrollments")
    .delete({ count: "exact" })
    .eq("import_batch_id", batchId)
    .eq("source", "historical_import");
  if (enrollDelErr) {
    // The results are already gone; report the partial revert rather than
    // implying the batch is fully undone.
    console.error("[results.historical-revert] enrollment delete:", enrollDelErr);
    return NextResponse.json(
      {
        error: `Results were removed, but the imported enrollment records could not be deleted. Remove them by hand.`,
        deleted: count ?? rows.length,
        batch_id: batchId,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    deleted: count ?? rows.length,
    enrollments_deleted: enrollDeleted ?? 0,
    batch_id: batchId,
  });
}
