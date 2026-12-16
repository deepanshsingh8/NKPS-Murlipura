import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@nkps/shared/lib/verify-admin";
import { resultMasterSubjectsPutSchema } from "@nkps/shared/lib/validations";

type RouteContext = { params: Promise<{ id: string }> };

// PUT /api/result-masters/[id]/subjects
// Wholesale replace the subjects list. The new list is written first and the
// subjects no longer on it are removed after, so a failure part way through
// never leaves the class with no subjects (and so no final result).
export async function PUT(request: NextRequest, context: RouteContext) {
  const admin = await verifyAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  // Confirm master exists before we blow away any children.
  const { data: master } = await admin
    .from("result_masters")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!master) {
    return NextResponse.json({ error: "Result master not found" }, { status: 404 });
  }

  const body = await request.json();
  const parsed = resultMasterSubjectsPutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { subjects } = parsed.data;

  // Dedupe check — UNIQUE(result_master_id, subject_id) on the DB, but we
  // want a nicer 400 than the raw 23505 error.
  const seen = new Set<string>();
  const dupes: string[] = [];
  for (const s of subjects) {
    if (seen.has(s.subject_id)) dupes.push(s.subject_id);
    seen.add(s.subject_id);
  }
  if (dupes.length > 0) {
    return NextResponse.json(
      {
        error: `Duplicate subject_id in payload: ${dupes.join(", ")}`,
        code: "DUPLICATE_SUBJECT",
      },
      { status: 400 }
    );
  }

  const rows = subjects.map((s) => ({
    result_master_id: id,
    subject_id: s.subject_id,
    role: s.role,
    pass_mark_value_override: s.pass_mark_value_override,
    sort_order: s.sort_order,
  }));

  let saved: Array<Record<string, unknown>> = [];
  if (rows.length > 0) {
    const { data, error: saveErr } = await admin
      .from("result_master_subjects")
      .upsert(rows, { onConflict: "result_master_id,subject_id" })
      .select(
        "id, result_master_id, subject_id, role, pass_mark_value_override, sort_order, created_at"
      )
      .order("sort_order", { ascending: true });
    if (saveErr) {
      console.error("[result-master-subjects.PUT] save:", saveErr);
      return NextResponse.json({ error: "Failed to update subjects" }, { status: 500 });
    }
    saved = data ?? [];
  }

  let removed = admin
    .from("result_master_subjects")
    .delete()
    .eq("result_master_id", id);
  if (rows.length > 0) {
    removed = removed.not(
      "subject_id",
      "in",
      `(${rows.map((r) => r.subject_id).join(",")})`
    );
  }
  const { error: delErr } = await removed;
  if (delErr) {
    console.error("[result-master-subjects.PUT] remove dropped:", delErr);
    return NextResponse.json(
      { error: "The list was saved, but subjects you removed are still on it. Save again." },
      { status: 500 }
    );
  }

  return NextResponse.json({ data: saved });
}
