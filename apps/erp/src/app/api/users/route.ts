import { NextResponse } from "next/server";
import { createAdminClient } from "@nkps/shared/lib/supabase/admin";
import { createClient } from "@nkps/shared/lib/supabase/server";
import { createUserSchema } from "@nkps/shared/lib/validations";
import { generateSecurePassword } from "@nkps/shared/lib/password";
import { storeTempPassword } from "@nkps/shared/lib/temp-credentials";
import { rateLimit } from "@nkps/shared/lib/rate-limit";
import { MIN_PASSWORD_LENGTH } from "@nkps/shared/lib/password-policy";
import { sendSetPasswordEmail } from "@nkps/shared/lib/auth-links";
import { writeAuditLog } from "@nkps/shared/lib/audit-log";
import {
  linkProfileToStudent,
  linkProfileToTeacher,
  linkProfileToParent,
  ensureTeacherRecord,
} from "@/lib/identity/link";
import { pickFreeAdmissionNo } from "@/lib/admission-no";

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

    // M4 — defense-in-depth. The route already requires admin, but creating an
    // auth user + sending a welcome email is a costly side effect; a future
    // regression that lowers the gate would expose unbounded user creation.
    const limit = await rateLimit({
      name: "erp-users-create",
      key: user.id,
      max: 30,
      windowSeconds: 3600,
    });
    if (!limit.ok) {
      return NextResponse.json(
        {
          error: `Too many users created in the last hour. Try again in ${Math.ceil(
            limit.resetSeconds / 60
          )} minute(s).`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const result = createUserSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: "Invalid data", details: result.error.flatten() },
        { status: 400 }
      );
    }

    const { full_name, email, phone, role } = result.data;

    // An admin may type a password to hand over in person; otherwise the
    // account gets a random one nobody is told, and the person gets in through
    // the set-password link emailed below. Either way the email carries no
    // password, and must_change_password (set below) makes a typed one
    // single-use.
    const typedPassword: unknown = body.password;
    if (
      typedPassword !== undefined &&
      typedPassword !== null &&
      typedPassword !== "" &&
      (typeof typedPassword !== "string" ||
        typedPassword.length < MIN_PASSWORD_LENGTH)
    ) {
      return NextResponse.json(
        {
          error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters, or leave it blank to send a set-password link only.`,
        },
        { status: 400 }
      );
    }
    const adminTypedPassword =
      typeof typedPassword === "string" && typedPassword.length > 0;
    const password = adminTypedPassword
      ? (typedPassword as string)
      : generateSecurePassword();

    const supabase = createAdminClient();

    const { data: newUser, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name, role },
    });

    if (error) {
      console.error("Create user error:", error);
      return NextResponse.json(
        { error: "Failed to create user" },
        { status: 500 }
      );
    }

    // Update the profile: set phone and flag for forced password change
    if (newUser.user) {
      await supabase
        .from("profiles")
        .update({
          phone: phone || null,
          must_change_password: true,
        })
        .eq("id", newUser.user.id);

      // Vault the temporary password so it stays retrievable from the users
      // page until the account sets its own (migration 902). The welcome email
      // below is best-effort; this is the fallback channel.
      await storeTempPassword(supabase, newUser.user.id, password, user.id);
    }

    // For admin/staff role: these carry no domain link, so the student/teacher/
    // parent branches below never run and the handle_new_user trigger's
    // hardcoded 'student' default would otherwise stick. Set role explicitly.
    // Service-role client bypasses the migration-061 self-update guard, and
    // migration-068's role↔link trigger is satisfied by leaving every link null.
    if ((role === "admin" || role === "staff") && newUser.user) {
      const { error: roleError } = await supabase
        .from("profiles")
        .update({
          role,
          teacher_id: null,
          student_id: null,
          parent_id: null,
        })
        .eq("id", newUser.user.id);
      if (roleError) {
        console.error(`Failed to set role for ${role} account:`, roleError);
      }
    }

    // For student role: create a students record and link it to the profile
    if (role === "student" && newUser.user) {
      // Collision-safe default admission number — a raw email local-part would
      // fail the UNIQUE(admission_no) constraint when two "firstname@…" users
      // exist, stranding this account as role='student' with no students row.
      const admissionNo = await pickFreeAdmissionNo(supabase, email);
      const { data: studentRecord, error: studentError } = await supabase
        .from("students")
        .insert({
          admission_no: admissionNo,
          full_name,
          email,
          phone: phone || null,
        })
        .select("id")
        .single();

      if (!studentError && studentRecord) {
        // Canonical link: sets role='student' + student_id in one update.
        await linkProfileToStudent(supabase, newUser.user.id, studentRecord.id);
      } else {
        console.error("Failed to create student record:", studentError);
      }
    }

    // For teacher role: create a teachers record and link it to the profile,
    // plus a matching staff_members row so the public staff listing is in
    // sync from day one (M23). Failures on either side are non-fatal — the
    // auth user + profile already exist and the admin can fix data later.
    if (role === "teacher" && newUser.user) {
      // Auto-generate employee_id: "TCH-" + timestamp suffix
      const employeeId = `TCH-${Date.now().toString(36).toUpperCase()}`;

      // Create the staff_members row first so we can link the teacher to it.
      // Default category 'tgt' is the most common ERP teacher slot — admin
      // can recategorize on the staff page afterwards.
      let staffMemberId: string | null = null;
      const { data: staffRecord, error: staffError } = await supabase
        .from("staff_members")
        .insert({
          name: full_name,
          subject: "—",
          category: "tgt",
          email: email || null,
          phone: phone || null,
        })
        .select("id")
        .single();
      if (!staffError && staffRecord) {
        staffMemberId = staffRecord.id as string;
      } else if (staffError) {
        console.error("Failed to create staff_members shadow:", staffError);
      }

      const { data: teacherRecord, error: teacherError } = await supabase
        .from("teachers")
        .insert({
          employee_id: employeeId,
          full_name,
          email,
          phone: phone || null,
          staff_member_id: staffMemberId,
        })
        .select("id")
        .single();

      if (!teacherError && teacherRecord) {
        // Canonical link: sets role='teacher' + teacher_id in one update.
        await linkProfileToTeacher(supabase, newUser.user.id, teacherRecord.id);
      } else {
        console.error("Failed to create teacher record:", teacherError);
      }
    }

    // For parent role: create a parents record and link it to the profile
    if (role === "parent" && newUser.user) {
      const { data: parentRecord, error: parentError } = await supabase
        .from("parents")
        .insert({
          full_name,
          email,
          phone: phone || "N/A",
          relationship: "guardian", // default; can be updated later
        })
        .select("id")
        .single();

      if (!parentError && parentRecord) {
        // Canonical link: sets role='parent' + parent_id in one update.
        await linkProfileToParent(supabase, newUser.user.id, parentRecord.id);
      } else {
        console.error("Failed to create parent record:", parentError);
      }
    }

    // Email a one-time set-password link (never the password). We don't abort
    // user creation if this fails, but we DO surface the failure: a random
    // password nobody knows plus an email that never arrived is an account no
    // one can enter. As the explicit fallback, a generated password comes back
    // for the admin to hand over in person; must_change_password makes it
    // single-use. A typed password the admin already has, so it is not echoed.
    let emailWarning: string | null = null;
    const delivery = await sendSetPasswordEmail(supabase, {
      email,
      fullName: full_name,
      role,
      kind: "new-account",
    });
    if (!delivery.delivered) {
      emailWarning = adminTypedPassword
        ? `Set-password email not sent (${delivery.reason}). Give them the password you typed, or use Reset password later to send a new link.`
        : `Set-password email not sent (${delivery.reason}). Share the temporary password below with the user directly.`;
    }

    // L16 — when we auto-create a teachers + staff_members shadow row, the
    // staff side defaults to category 'tgt' and subject '—'. Surface a
    // notice so the admin remembers to recategorize on /people/staff.
    const staffNotice =
      role === "teacher"
        ? "A staff_members entry was auto-created with default category 'tgt' and subject '—'. Visit /people/staff to recategorize."
        : null;

    await writeAuditLog(supabase, {
      actorId: user.id,
      actorRole: callerProfile.role,
      action: "user.create",
      targetTable: "profiles",
      targetId: newUser.user?.id ?? null,
      details: {
        role,
        password_typed_by_admin: adminTypedPassword,
        email_delivered: delivery.delivered,
      },
      request,
    });

    return NextResponse.json({
      success: true,
      user: newUser.user,
      email_warning: emailWarning,
      staff_notice: staffNotice,
      email_delivered: delivery.delivered,
      ...(emailWarning && !adminTypedPassword
        ? { generated_password: password }
        : {}),
    });
  } catch (err) {
    console.error("API error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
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

    const body = await request.json();
    const { id, role } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "User id is required" }, { status: 400 });
    }

    // ── Super-admin grant / revoke (migration 135) ─────────────────────────
    // `{ id, is_super_admin: boolean }`. The flag is service-role-only at the
    // DB, so this is the only way to set it. Who may call it:
    //   - a super admin, or
    //   - while NO super admin exists yet, any admin (the bootstrap — there is
    //     no other way in without SQL). The window closes on the first grant.
    // The last super admin cannot be revoked: refunds would then have nobody
    // able to approve them.
    if (typeof body.is_super_admin === "boolean") {
      const supabase = createAdminClient();
      const wanted: boolean = body.is_super_admin;

      const [{ data: callerRow }, { count: superCount }, { data: target }] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("is_super_admin")
            .eq("id", user.id)
            .maybeSingle(),
          supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("is_super_admin", true),
          supabase
            .from("profiles")
            .select("role, is_super_admin")
            .eq("id", id)
            .maybeSingle(),
        ]);

      const callerIsSuper = callerRow?.is_super_admin === true;
      const bootstrap = (superCount ?? 0) === 0;
      if (!callerIsSuper && !bootstrap) {
        return NextResponse.json(
          { error: "Only a super admin can grant or revoke super admin." },
          { status: 403 }
        );
      }
      if (!target) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      if (wanted && target.role !== "admin") {
        return NextResponse.json(
          { error: "Only an admin can be made a super admin. Change the role first." },
          { status: 400 }
        );
      }
      if (!wanted && target.is_super_admin && (superCount ?? 0) <= 1) {
        return NextResponse.json(
          {
            error:
              "This is the last super admin. Grant someone else first, then revoke.",
          },
          { status: 409 }
        );
      }
      if (target.is_super_admin === wanted) {
        return NextResponse.json({ success: true, unchanged: true });
      }

      const { error: flagErr } = await supabase
        .from("profiles")
        .update({ is_super_admin: wanted, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (flagErr) {
        console.error("Update is_super_admin error:", flagErr);
        return NextResponse.json(
          { error: "Failed to update super admin" },
          { status: 500 }
        );
      }

      await writeAuditLog(supabase, {
        actorId: user.id,
        actorRole: callerProfile.role,
        action: "user.super_admin_change",
        targetTable: "profiles",
        targetId: id,
        details: { to: wanted, bootstrap: bootstrap && !callerIsSuper },
        request,
      });
      return NextResponse.json({ success: true });
    }

    // ── Activate / deactivate ─────────────────────────────────────────────
    // `{ id, is_active: boolean }`. Used to be a browser-client UPDATE from the
    // users page, which the migration-061 column grant (full_name, phone,
    // avatar_url only) silently refused. Admin-only like the rest of PATCH.
    if (typeof body.is_active === "boolean") {
      if (id === user.id) {
        return NextResponse.json(
          { error: "You cannot deactivate your own login" },
          { status: 400 }
        );
      }
      const supabase = createAdminClient();
      const { error: activeErr } = await supabase
        .from("profiles")
        .update({ is_active: body.is_active, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (activeErr) {
        console.error("Update is_active error:", activeErr);
        return NextResponse.json(
          { error: "Failed to update user status" },
          { status: 500 }
        );
      }
      return NextResponse.json({ success: true });
    }

    if (!role) {
      return NextResponse.json(
        { error: "User id and role are required" },
        { status: 400 }
      );
    }

    const validRoles = ["admin", "staff", "teacher", "student", "parent"];
    if (!validRoles.includes(role)) {
      return NextResponse.json(
        { error: "Invalid role" },
        { status: 400 }
      );
    }

    // Prevent changing own role
    if (id === user.id) {
      return NextResponse.json(
        { error: "You cannot change your own role" },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();

    // For the audit row: the role this account is moving away from.
    const { data: before } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", id)
      .maybeSingle();
    const audit = (details: Record<string, unknown> = {}) =>
      writeAuditLog(supabase, {
        actorId: user.id,
        actorRole: callerProfile.role,
        action: "user.role_change",
        targetTable: "profiles",
        targetId: id,
        details: { from: (before?.role as string | undefined) ?? null, to: role, ...details },
        request,
      });

    // Switching a login TO teacher requires a linked teacher record (migration
    // 068). Staff-role accounts carry no teacher link and there's no
    // teacher-linking UI, so this used to dead-end with "needs a linked teacher
    // record first". Instead, self-heal: reuse the account's existing teacher
    // record, or find-or-create one (by email) and link it atomically via the
    // identity service. This is the common "created as staff by mistake, should
    // be a teacher" repair.
    if (role === "teacher") {
      const { data: existing } = await supabase
        .from("profiles")
        .select("full_name, email, phone, teacher_id")
        .eq("id", id)
        .maybeSingle();
      if (!existing) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }

      let teacherId = existing.teacher_id as string | null;
      if (!teacherId) {
        const ensured = await ensureTeacherRecord(supabase, {
          email: (existing.email as string | null) ?? null,
          fullName: (existing.full_name as string | null) ?? "Teacher",
          phone: (existing.phone as string | null) ?? null,
        });
        if ("error" in ensured) {
          return NextResponse.json(
            { error: ensured.error },
            { status: ensured.status }
          );
        }
        teacherId = ensured.teacherId;
      }

      const linked = await linkProfileToTeacher(supabase, id, teacherId);
      if (!linked.ok) {
        return NextResponse.json({ error: linked.error }, { status: linked.status });
      }
      await audit();
      return NextResponse.json({ success: true });
    }

    // Keep links consistent with the new role (migration 068 trigger): clear
    // any domain link that the target role may not hold. student_id only for
    // 'student'; parent_id only for 'parent'. If the new role REQUIRES a link
    // it doesn't have (parent with no record), the trigger rejects it — we map
    // that to an actionable message ('parent'/'student' have a Link-record UI).
    const patch: Record<string, unknown> = {
      role,
      updated_at: new Date().toISOString(),
    };
    if (role !== "admin") patch.teacher_id = null;
    if (role !== "student") patch.student_id = null;
    if (role !== "parent") patch.parent_id = null;

    const { error } = await supabase.from("profiles").update(patch).eq("id", id);

    if (error) {
      console.error("Update role error:", error);
      const needsLink =
        role === "parent" && /requires parent_id/.test(error.message ?? "");
      return NextResponse.json(
        {
          error: needsLink
            ? `Switching to ${role} needs a linked ${role} record first. Use "Create user" for a new ${role}, or the "Link record" tool.`
            : "Failed to update role",
        },
        { status: needsLink ? 409 : 500 }
      );
    }

    // Editor capability is only valid for staff/teacher (and admin, which
    // bypasses the table). When the new role can't hold capability, drop any
    // stale grants so a future re-promotion doesn't reinstate the old set.
    const dropsGrants = role === "admin" || role === "student" || role === "parent";
    if (dropsGrants) {
      await supabase
        .from("editor_permissions")
        .delete()
        .eq("editor_id", id);
    }

    await audit(dropsGrants ? { editor_permissions_cleared: true } : {});
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Update role error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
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

    const { id } = await request.json();
    if (!id) {
      return NextResponse.json({ error: "User id required" }, { status: 400 });
    }

    // Prevent self-deletion
    if (id === user.id) {
      return NextResponse.json(
        { error: "You cannot delete your own account" },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();

    // Check for linked entity records
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, student_id, teacher_id, parent_id")
      .eq("id", id)
      .single();

    // Delete linked students record if exists
    if (profile?.student_id) {
      await supabase.from("students").delete().eq("id", profile.student_id);
    }

    // Retire — do NOT delete — the linked teachers record, and deactivate the
    // linked staff_members row with it so the public staff listing follows.
    //
    // This used to delete both. Two reasons it no longer does (migration 116):
    //   1. It could not work. `timetable_periods.teacher_id` and
    //      `class_subjects.teacher_id` have no ON DELETE rule, so deleting a
    //      teacher who has ever been timetabled fails with 23503 and the whole
    //      user deletion aborted on it.
    //   2. Even when it did work it erased who taught what — the schedule and
    //      subject-assignment history of a real person, gone because their
    //      portal login was removed.
    // Removing a login is not the same act as someone leaving the school, so
    // the teacher record survives, flagged inactive, and disappears from every
    // teacher dropdown the same way a retirement does.
    if (profile?.teacher_id) {
      const today = new Date().toISOString().slice(0, 10);
      const { data: teacherRow } = await supabase
        .from("teachers")
        .select("staff_member_id, date_of_leaving")
        .eq("id", profile.teacher_id)
        .maybeSingle();
      await supabase
        .from("teachers")
        .update({
          is_active: false,
          date_of_leaving: teacherRow?.date_of_leaving ?? today,
          leaving_reason: "Portal user deleted",
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.teacher_id);
      if (teacherRow?.staff_member_id) {
        await supabase
          .from("staff_members")
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq("id", teacherRow.staff_member_id);
      }
    }

    // Delete linked parents record if exists
    if (profile?.parent_id) {
      await supabase.from("parents").delete().eq("id", profile.parent_id);
    }

    // Delete the auth user (this cascades to profiles via Supabase's built-in
    // trigger). If another table still has a NOT-NULL / RESTRICT FK to
    // profiles(id), Postgres aborts the cascade and the auth-user deletion
    // fails with a 23503 foreign_key_violation. Surface the actual message
    // so admins see what's blocking instead of a generic "Failed to delete".
    const { error } = await supabase.auth.admin.deleteUser(id);

    if (error) {
      // The detail (which table still points at this profile) stays in the
      // server log; it names tables and constraints.
      console.error("Delete user error:", error);
      const raw = (error.message ?? "").toLowerCase();
      const isFkViolation = raw.includes("foreign key") || raw.includes("violates");
      return NextResponse.json(
        {
          error: isFkViolation
            ? "Cannot delete user: this account is still referenced by other records."
            : "Failed to delete user",
        },
        { status: isFkViolation ? 409 : 500 }
      );
    }

    await writeAuditLog(supabase, {
      actorId: user.id,
      actorRole: callerProfile.role,
      action: "user.delete",
      targetTable: "profiles",
      targetId: id,
      details: {
        role: (profile?.role as string | undefined) ?? null,
        student_deleted: Boolean(profile?.student_id),
        teacher_retired: Boolean(profile?.teacher_id),
        parent_deleted: Boolean(profile?.parent_id),
      },
      request,
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Delete user error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
