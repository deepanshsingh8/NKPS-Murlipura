import { NextResponse } from "next/server";
import { createAdminClient } from "@nkps/shared/lib/supabase/admin";
import { createClient } from "@nkps/shared/lib/supabase/server";
import { sendSetPasswordEmail } from "@nkps/shared/lib/auth-links";
import { generateSecurePassword } from "@nkps/shared/lib/password";
import { storeTempPassword } from "@nkps/shared/lib/temp-credentials";
import { rateLimit } from "@nkps/shared/lib/rate-limit";
import { writeAuditLog } from "@nkps/shared/lib/audit-log";
import {
  linkProfileToStudent,
  linkProfileToTeacher,
  linkProfileToParent,
  linkParentAccountToStudent,
  ensureParentRecord,
} from "@/lib/identity/link";
import { pickFreeAdmissionNo } from "@/lib/admission-no";
import { findStudentByAdmissionNo } from "@/lib/identity/student-lookup";

// auth-js error codes (matched on `code`, as create-portal-user.ts does).
// Only the known, actionable ones get their own message; anything else keeps
// a generic one — never the raw auth error.
function describeCreateUserFailure(
  err: { code?: string; status?: number; message?: string },
  email: string,
  fullName: string
): { message: string; code: string; status: number } {
  if (err.code === "email_exists" || err.code === "user_already_exists") {
    return {
      code: "EMAIL_EXISTS",
      status: 409,
      message: `${email} already has a portal account, so a new one can't be created from this request — approving it again will fail the same way. Reject this request and ask ${fullName} to sign in with that email (Forgot password works if they don't know it). To connect that account to a student record, use "Link record" on its row in the Users list.`,
    };
  }
  if (err.code === "email_address_invalid" || err.code === "validation_failed") {
    return {
      code: "EMAIL_INVALID",
      status: 400,
      message: `The email on this request (${email}) isn't a valid address, so no account can be made for it. Reject the request and ask ${fullName} to register again with a working email.`,
    };
  }
  if (err.code === "over_request_rate_limit" || err.status === 429) {
    return {
      code: "AUTH_RATE_LIMITED",
      status: 429,
      message:
        "The sign-in service is busy. Wait a minute and approve this request again — it is still pending.",
    };
  }
  return {
    code: "CREATE_USER_FAILED",
    status: 500,
    message:
      "The account could not be created, so the request is still pending. Try again in a few minutes; if it keeps failing, reject it and ask the person to register again.",
  };
}

export async function POST(request: Request) {
  try {
    // Verify the caller is an admin
    const serverSupabase = await createClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: callerProfile } = await serverSupabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!callerProfile || callerProfile.role !== "admin") {
      return NextResponse.json(
        { error: "Forbidden: admin access required" },
        { status: 403 }
      );
    }

    // M4 — defense-in-depth (auth user creation + welcome email side effect).
    const limit = await rateLimit({
      name: "registrations-approve",
      key: user.id,
      max: 30,
      windowSeconds: 3600,
    });
    if (!limit.ok) {
      return NextResponse.json(
        {
          error: `Too many approvals in the last hour. Try again in ${Math.ceil(
            limit.resetSeconds / 60
          )} minute(s).`,
        },
        { status: 429 }
      );
    }

    const { id } = await request.json();
    if (!id) {
      return NextResponse.json(
        { error: "Registration request ID is required" },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();

    // Atomic claim: flip pending → approved in a single statement and use
    // the row that was actually returned. If two admins click "approve" at
    // the same time, only one gets a row back; the other returns null and
    // we bail out before any auth-user is created.
    const { data: claimed, error: claimError } = await supabase
      .from("registration_requests")
      .update({
        status: "approved",
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();

    if (claimError) {
      console.error("Approve claim error:", claimError);
      return NextResponse.json(
        { error: "Failed to claim registration request" },
        { status: 500 }
      );
    }
    if (!claimed) {
      // Either the id is unknown or another admin already claimed it.
      // Determine which so the UI can show a useful message.
      const { data: existing } = await supabase
        .from("registration_requests")
        .select("status")
        .eq("id", id)
        .maybeSingle();
      if (!existing) {
        return NextResponse.json(
          { error: "Registration request not found" },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: `This request has already been ${existing.status}` },
        { status: 409 }
      );
    }
    const registration = claimed;

    // A random password nobody is told. The registrant gets in through the
    // one-time set-password link emailed below; this value only ever leaves
    // the server as the fallback for a failed email (see the end of the route).
    const password = generateSecurePassword();
    const { full_name, email, phone, role } = registration;

    // Create the Supabase auth user
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name, role },
    });

    if (createError) {
      console.error("Create user error:", createError);
      // Auth creation failed but we already claimed the row above. Revert
      // it to "pending" so an admin can retry — otherwise the request is
      // stranded in "approved" state with no auth user behind it.
      await supabase
        .from("registration_requests")
        .update({ status: "pending", reviewed_by: null, reviewed_at: null })
        .eq("id", id);
      // Say which failure it was. A bare "Failed to create user account"
      // left the approver retrying a request that can never succeed: the
      // usual cause is an email that already has a portal account, which no
      // number of retries will change.
      const failure = describeCreateUserFailure(createError, email, full_name);
      return NextResponse.json(
        { error: failure.message, code: failure.code },
        { status: failure.status }
      );
    }

    // Update profile with phone and forced password change
    if (newUser.user) {
      await supabase
        .from("profiles")
        .update({
          phone: phone || null,
          must_change_password: true,
        })
        .eq("id", newUser.user.id);

      // Keep the temporary password readable by an admin until the user sets
      // their own — the welcome email below can fail silently, and this is
      // then the only way to hand the credentials over (migration 902).
      await storeTempPassword(supabase, newUser.user.id, password, user.id);
    }

    // Surfaced to the admin UI when a record link couldn't be fully made, so
    // they know to finish it via the "Link record" tool rather than assuming
    // the account is fully set up.
    let linkWarning: string | null = null;
    const userId = newUser.user?.id ?? null;

    // Role + domain-record wiring goes through the canonical identity service,
    // which ALWAYS sets `role` alongside the link in one update (handle_new_user
    // left it as 'student'), enforces 1:1, and is idempotent. (migration 068)
    if (userId && role === "student") {
      // Admission numbers must be unique. The previous default of
      // `email.split("@")[0]` collides for any two `firstname@*` registrants —
      // try it first, then fall back to a year-prefixed random suffix.
      const candidate = await pickFreeAdmissionNo(supabase, email);
      const { data: studentRecord, error: studentError } = await supabase
        .from("students")
        .insert({ admission_no: candidate, full_name, email, phone: phone || null })
        .select("id")
        .single();
      if (!studentError && studentRecord) {
        const linked = await linkProfileToStudent(supabase, userId, studentRecord.id);
        if (!linked.ok) linkWarning = `Account created, but linking the student record failed: ${linked.error}`;
      } else {
        console.error("Failed to create student record:", studentError);
        linkWarning = "Account created, but the student record could not be created. Use the \"Link record\" tool.";
      }
    } else if (userId && role === "teacher") {
      // Self-registered teacher: provision a teachers record, then link.
      const { randomBytes } = await import("crypto");
      const employeeId = `TCH-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
      const { data: teacherRecord, error: teacherError } = await supabase
        .from("teachers")
        .insert({ employee_id: employeeId, full_name, email, phone: phone || null })
        .select("id")
        .single();
      if (!teacherError && teacherRecord) {
        const linked = await linkProfileToTeacher(supabase, userId, teacherRecord.id);
        if (!linked.ok) linkWarning = `Account created, but linking the teacher record failed: ${linked.error}`;
      } else {
        console.error("Failed to create teacher record:", teacherError);
        linkWarning = "Account created, but the teacher record could not be created. Use the \"Link record\" tool.";
      }
    } else if (userId && role === "parent") {
      const relationship = (registration.relationship || "guardian") as
        | "father"
        | "mother"
        | "guardian";
      const profileInfo = { email, fullName: full_name, phone };

      // Resolve the child (if an admission number was given) up front. The
      // number came off a public form, so it is matched leniently on case and
      // whitespace — a parent who typed theirs in lower case used to land here
      // unlinked and then hit the same byte comparison again from "Add Child".
      let studentId: string | null = null;
      if (registration.student_admission_no) {
        const studentRecord = await findStudentByAdmissionNo<{
          id: string;
          admission_no: string;
        }>(supabase, registration.student_admission_no, "id, admission_no");
        studentId = studentRecord?.id ?? null;
      }

      if (studentId) {
        const linked = await linkParentAccountToStudent(supabase, {
          profileId: userId,
          profile: profileInfo,
          studentId,
          relationship,
        });
        if (!linked.ok) {
          linkWarning = `Account created, but linking to the child failed: ${linked.error} Use the "Link record" tool.`;
        }
      } else {
        // No / unknown admission number: STILL set up the parent record and
        // role so the account lands on the parent dashboard and can "Add Child"
        // itself. (Previously the role was never set and the parent was stranded
        // on the student dashboard — the root cause of the linking failure.)
        const parent = await ensureParentRecord(supabase, profileInfo);
        if ("error" in parent) {
          linkWarning = "Account created, but the parent record could not be set up. Use the \"Link record\" tool.";
        } else {
          const linked = await linkProfileToParent(supabase, userId, parent.parentId);
          linkWarning = !linked.ok
            ? `Account created, but setting up the parent profile failed: ${linked.error}`
            : registration.student_admission_no
              ? `Account created, but no student matches admission no "${registration.student_admission_no}". ${full_name} can add the child from their dashboard, or link it via the "Link record" tool.`
              : `Account created without a child link (no admission number was provided). ${full_name} can add a child from their dashboard.`;
        }
      }
    }

    // (status already flipped at the top atomically; nothing else to do here.)

    // Email a one-time set-password link — never the password. Only if that
    // fails does the password come back to the admin UI, as the explicit
    // fallback for handing over in person (must_change_password makes it
    // single-use); otherwise no credential leaves the server at all.
    const delivery = await sendSetPasswordEmail(supabase, {
      email,
      fullName: full_name,
      role,
      kind: "new-account",
    });
    const emailDelivered = delivery.delivered;

    await writeAuditLog(supabase, {
      actorId: user.id,
      actorRole: callerProfile.role,
      action: "registration.approve",
      targetTable: "registration_requests",
      targetId: id,
      details: {
        role,
        created_user_id: userId,
        link_warning: linkWarning !== null,
        email_delivered: emailDelivered,
      },
      request,
    });

    return NextResponse.json({
      success: true,
      user_id: newUser.user?.id ?? null,
      email,
      email_delivered: emailDelivered,
      ...(emailDelivered ? {} : { generated_password: password }),
      ...(linkWarning ? { link_warning: linkWarning } : {}),
    });
  } catch (err) {
    console.error("Approve registration error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
