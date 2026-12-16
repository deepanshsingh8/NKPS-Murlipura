"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { Button } from "@nkps/shared/components/ui/button";
import { Input } from "@nkps/shared/components/ui/input";
import { Label } from "@nkps/shared/components/ui/label";
import { Badge } from "@nkps/shared/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@nkps/shared/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nkps/shared/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import {
  SortFilterHead,
  TableFilterSummary,
  useTableControls,
  type TableColumns,
} from "@nkps/shared/components/ui/data-table";
import { TableExportButton } from "@nkps/shared/components/ui/table-export-button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@nkps/shared/components/ui/tabs";
import { confirmAction } from "@nkps/shared/components/ui/confirm-action";
import { HoldButton } from "@nkps/shared/components/ui/hold-button";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { LinkHealthPanel } from "@/components/admin/LinkHealthPanel";
import { TableSkeleton } from "@/components/admin/TableSkeleton";
import { toast } from "sonner";
import { MIN_PASSWORD_LENGTH } from "@nkps/shared/lib/password-policy";
import {
  Plus,
  Trash2,
  Loader2,
    Copy,
  UserPlus,
  ShieldCheck,
  Users,
  CheckCircle2,
  XCircle,
  KeyRound,
  Link2,
  RotateCcwKey,
  Eye,
} from "lucide-react";
import { adminFetch } from "@nkps/shared/lib/admin-api";
import { useIsSuperAdmin } from "@nkps/shared/hooks/useIsAdmin";
import type { Profile, UserRole, RegistrationRequest, RegistrationStatus } from "@nkps/shared/types";
import { EditorPermissionsDialog } from "@/components/EditorPermissionsDialog";
import {
  TempPasswordDialog,
  type TempPasswordTarget,
} from "@/components/TempPasswordDialog";
import { SearchInput } from "@nkps/shared/components/ui/search-input";

const ROLES: UserRole[] = ["admin", "staff", "teacher", "student", "parent"];

const roleBadgeColors: Record<UserRole, string> = {
  admin: "bg-red-100 dark:bg-red-950/30 text-red-700 dark:text-red-400",
  staff: "bg-purple-100 dark:bg-purple-950/30 text-purple-700 dark:text-purple-400", // color-ok: five-way role category — staff and teacher must not share a hue
  teacher: "bg-blue-100 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400",
  student: "bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400",
  parent: "bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400",
};

const regStatusBadgeColors: Record<RegistrationStatus, string> = {
  pending: "bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400",
  approved: "bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400",
  rejected: "bg-red-100 dark:bg-red-950/30 text-red-700 dark:text-red-400",
};

const regRoleBadgeColors: Record<string, string> = {
  teacher: "bg-blue-100 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400",
  student: "bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400",
  parent: "bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400",
};

export default function AdminUsersPage() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "registrations" ? "registrations" : "all";

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState(initialTab);

  // Form state
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<UserRole>("student");
  const [password, setPassword] = useState("");
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);

  // Registration state
  const [requests, setRequests] = useState<RegistrationRequest[]>([]);
  const [regLoading, setRegLoading] = useState(true);
  const [regSearch, setRegSearch] = useState("");
  const [regSubTab, setRegSubTab] = useState("pending");
  // Every request with an approve/reject in flight. A single id here let a
  // second click clear the first row's spinner and re-enable its buttons
  // mid-request, inviting a double approval.
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const markProcessing = (id: string, on: boolean) =>
    setProcessingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  // Admin password reset: the row currently being reset, and the credential to
  // hand over once it is. Held in state rather than a toast because it must
  // stay on screen until the admin has copied it — it is never shown again.
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{
    name: string;
    email: string;
    password: string;
    emailDelivered: boolean;
    emailWarning: string | null;
    flagWarning: string | null;
  } | null>(null);

  // Reject dialog
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Approvals whose set-password email failed, with the one-time password to
  // hand over instead. A list, not one slot: approving several in a row used
  // to overwrite the first password with the second, and it is never shown
  // again once the dialog closes.
  const [fallbackPasswords, setFallbackPasswords] = useState<
    Array<{ id: string; name: string; email: string; password: string }>
  >([]);

  // Temporary-password dialog (reveal / issue credentials for accounts that
  // never received a welcome email)
  const [tempPwdOpen, setTempPwdOpen] = useState(false);
  // Ids, not snapshots: the dialog can flip must_change_password (a reset), and
  // the list it renders has to follow the refreshed profiles rather than the
  // state the rows were in when it opened.
  const [tempPwdIds, setTempPwdIds] = useState<string[]>([]);

  // Editor permissions dialog
  const [permsDialogOpen, setPermsDialogOpen] = useState(false);
  const [permsTargetId, setPermsTargetId] = useState<string | null>(null);
  const [permsTargetName, setPermsTargetName] = useState("");

  // Link account → student record dialog (admin repair tool)
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<Profile | null>(null);
  const [linkAdmissionNo, setLinkAdmissionNo] = useState("");
  const [linkVerifying, setLinkVerifying] = useState(false);
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const [linkResult, setLinkResult] = useState<{
    full_name: string;
    admission_no: string;
    class_label: string | null;
    is_active: boolean;
  } | null>(null);
  const [linkRelationship, setLinkRelationship] = useState<
    "father" | "mother" | "guardian"
  >("guardian");

  const supabase = createClient();

  const fetchProfiles = async () => {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Failed to fetch users");
      return;
    }

    setProfiles((data as Profile[]) ?? []);
    setLoading(false);
  };

  const fetchRequests = async () => {
    try {
      const res = await adminFetch("/api/registrations");
      const data = await res.json();
      if (res.ok) {
        setRequests(data.data ?? []);
      }
    } catch {
      toast.error("Failed to fetch registrations");
    } finally {
      setRegLoading(false);
    }
  };

  useEffect(() => {
    fetchProfiles();
    fetchRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredProfiles = profiles.filter((p) => {
    const matchesTab =
      activeTab === "all" || activeTab === "registrations" || p.role === activeTab;
    const matchesSearch =
      !search ||
      p.full_name.toLowerCase().includes(search.toLowerCase()) ||
      p.email.toLowerCase().includes(search.toLowerCase());
    return matchesTab && matchesSearch;
  });

  const regCounts = {
    all: requests.length,
    pending: requests.filter((r) => r.status === "pending").length,
    approved: requests.filter((r) => r.status === "approved").length,
    rejected: requests.filter((r) => r.status === "rejected").length,
  };

  const filteredRequests = requests.filter((r) => {
    const matchesTab = regSubTab === "all" || r.status === regSubTab;
    const matchesSearch =
      !regSearch ||
      r.full_name.toLowerCase().includes(regSearch.toLowerCase()) ||
      r.email.toLowerCase().includes(regSearch.toLowerCase());
    return matchesTab && matchesSearch;
  });

  // Header sort/filter accessors for the two tables on this page.
  const profileColumns = useMemo<TableColumns<Profile>>(
    () => ({
      full_name: { label: "Name", value: (p) => p.full_name, filter: "text" },
      email: { label: "Email", value: (p) => p.email, filter: "text" },
      role: { label: "Role", value: (p) => p.role },
      status: {
        label: "Status",
        value: (p) => (p.is_active ? "Active" : "Inactive"),
      },
      created: {
        label: "Created",
        value: (p) => new Date(p.created_at).toLocaleDateString(),
        sortValue: (p) => new Date(p.created_at).getTime(),
      },
    }),
    []
  );
  const profileTable = useTableControls({
    rows: filteredProfiles,
    columns: profileColumns,
  });

  const requestColumns = useMemo<TableColumns<RegistrationRequest>>(
    () => ({
      full_name: { label: "Name", value: (r) => r.full_name, filter: "text" },
      email: { label: "Email", value: (r) => r.email, filter: "text" },
      phone: { label: "Phone", value: (r) => r.phone || null, filter: "text" },
      role: { label: "Role", value: (r) => r.role },
      status: { label: "Status", value: (r) => r.status },
      submitted: {
        label: "Submitted",
        value: (r) => new Date(r.created_at).toLocaleDateString(),
        sortValue: (r) => new Date(r.created_at).getTime(),
      },
    }),
    []
  );
  const requestTable = useTableControls({
    rows: filteredRequests,
    columns: requestColumns,
  });

  const resetForm = () => {
    setFullName("");
    setEmail("");
    setPhone("");
    setRole("student");
    setPassword("");
    setGeneratedPassword(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          phone: phone || undefined,
          role,
          password: password || undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to create user");
        setSubmitting(false);
        return;
      }

      toast.success("User created successfully");
      if (data.email_warning) {
        toast.warning(data.email_warning, { duration: 10000 });
        // Email delivery failed — show the generated password so the admin can
        // hand it over. (Absent when the admin typed one: they already have it.)
        setGeneratedPassword(data.generated_password ?? null);
      } else {
        toast.success("A link to set their password was emailed to the user");
      }
      // L16 — surface the auto-created staff_members default so the admin
      // remembers to recategorize ('tgt' / '—' is rarely the right slot).
      if (data.staff_notice) {
        toast.info(data.staff_notice, { duration: 12000 });
      }
      await fetchProfiles();
    } catch {
      toast.error("Failed to create user");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (profile: Profile, newRole: UserRole) => {
    if (newRole === profile.role) return;

    try {
      const res = await adminFetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: profile.id, role: newRole }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to update role");
        return;
      }

      toast.success(`Role changed to ${newRole}`);
      await fetchProfiles();
    } catch {
      toast.error("Failed to update role");
    }
  };

  const handleDeactivate = async (profile: Profile) => {
    const newStatus = !profile.is_active;
    // Through the API: migration 061 lets the browser client update only
    // full_name / phone / avatar_url on profiles, so a direct UPDATE here was
    // refused at the column grant.
    const res = await adminFetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: profile.id, is_active: newStatus }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error || "Failed to update user status");
      return;
    }

    toast.success(
      newStatus ? "User activated" : "User deactivated"
    );
    await fetchProfiles();
  };

  // Super admin (migration 135): the one extra right to refund fee payments
  // and approve refund requests. Only a super admin may grant it — except
  // while nobody holds it yet, when any admin may set the first one.
  const isSuperAdmin = useIsSuperAdmin();
  const superAdminCount = profiles.filter((p) => p.is_super_admin).length;
  const canManageSuperAdmin = isSuperAdmin === true || superAdminCount === 0;
  const [superBusyId, setSuperBusyId] = useState<string | null>(null);
  const handleSuperAdminToggle = async (profile: Profile) => {
    const wanted = !profile.is_super_admin;
    if (
      !(await confirmAction(
        wanted
          ? {
              title: `Make ${profile.full_name} a super admin?`,
              description:
                "They will be able to refund fee payments and approve refund requests.",
              confirmLabel: "Grant super admin",
              hold: false,
            }
          : {
              title: `Revoke super admin from ${profile.full_name}?`,
              description:
                "They will no longer be able to refund or approve refunds.",
              confirmLabel: "Revoke super admin",
              hold: false,
            }
      ))
    ) {
      return;
    }
    setSuperBusyId(profile.id);
    try {
      const res = await adminFetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: profile.id, is_super_admin: wanted }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Failed to update super admin");
        return;
      }
      toast.success(wanted ? "Super admin granted" : "Super admin revoked");
      await fetchProfiles();
    } finally {
      setSuperBusyId(null);
    }
  };

  // Admin-initiated password reset. The self-service "Forgot password" flow
  // mails a link and is the right path when mail is working; this one does not
  // depend on mail at all, so it still works when it is not. The new password
  // comes back in the response for the admin to hand over — see the route for
  // why that trade is made.
  const handleResetPassword = async (profile: Profile) => {
    if (
      !(await confirmAction({
        title: `Reset the password for ${profile.full_name}?`,
        description:
          "Their current password stops working immediately. They will be emailed a link to set a new one, and you will be shown a temporary password to give them in person in case the email doesn't reach them.",
        confirmLabel: "Reset password",
        hold: false,
      }))
    )
      return;

    setResettingId(profile.id);
    try {
      const res = await adminFetch("/api/users/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: profile.id }),
      });
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to reset password");
        return;
      }

      setResetResult({
        name: (data.full_name as string) || profile.full_name,
        email: (data.email as string) || profile.email || "",
        password: data.temporary_password as string,
        emailDelivered: data.email_delivered === true,
        emailWarning: (data.email_warning as string | null) ?? null,
        flagWarning: (data.flag_warning as string | null) ?? null,
      });
    } catch {
      toast.error("Failed to reset password");
    } finally {
      setResettingId(null);
    }
  };

  const handleDelete = async (profile: Profile) => {
    if (
      !(await confirmAction({
        title: `Delete ${profile.full_name}?`,
        description:
          "This removes their login and all profile data. This cannot be undone.",
        confirmLabel: "Delete user",
      }))
    )
      return;

    try {
      const res = await adminFetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: profile.id }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to delete user");
        return;
      }

      toast.success("User deleted");
      await fetchProfiles();
    } catch {
      toast.error("Failed to delete user");
    }
  };

  // Registration handlers
  const handleApprove = async (id: string, name: string) => {
    if (processingIds.has(id)) return;
    markProcessing(id, true);
    try {
      const res = await adminFetch("/api/registrations/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });

      const data = await res.json();

      if (!res.ok) {
        // The coded failures explain what to do next and run to a few
        // sentences — give the approver time to read them.
        toast.error(data.error || "Failed to approve registration", {
          duration: data.code ? 15000 : undefined,
        });
        return;
      }

      if (data.email_delivered === false && data.generated_password) {
        // Fallback path — email failed, surface password so admin can share manually.
        toast.warning("Registration approved, but the set-password email couldn't be sent. Share the password below with the user.", { duration: 10000 });
        setFallbackPasswords((prev) => [
          ...prev.filter((p) => p.id !== id),
          { id, name, email: data.email ?? "", password: data.generated_password },
        ]);
      } else {
        toast.success("Registration approved — a set-password link was emailed");
      }
      if (data.link_warning) {
        toast.warning(data.link_warning, { duration: 12000 });
      }
      await fetchRequests();
      await fetchProfiles();
    } catch {
      toast.error("Failed to approve registration");
    } finally {
      markProcessing(id, false);
    }
  };

  const openRejectDialog = (id: string) => {
    setRejectTargetId(id);
    setRejectReason("");
    setRejectDialogOpen(true);
  };

  const handleReject = async () => {
    if (!rejectTargetId) return;
    const targetId = rejectTargetId;
    if (processingIds.has(targetId)) return;
    markProcessing(targetId, true);
    setRejectDialogOpen(false);

    try {
      const res = await adminFetch("/api/registrations/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: targetId, reason: rejectReason || undefined }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to reject registration");
        return;
      }

      toast.success("Registration rejected");
      await fetchRequests();
    } catch {
      toast.error("Failed to reject registration");
    } finally {
      markProcessing(targetId, false);
      setRejectTargetId(null);
    }
  };

  // ---- Link account → student record (admin repair tool) ----
  const openLinkDialog = (profile: Profile) => {
    setLinkTarget(profile);
    setLinkAdmissionNo("");
    setLinkResult(null);
    setLinkRelationship("guardian");
    setLinkDialogOpen(true);
  };

  const verifyAdmission = async () => {
    if (!linkAdmissionNo.trim()) return;
    setLinkVerifying(true);
    setLinkResult(null);
    try {
      const res = await adminFetch(
        `/api/students/link-account?admission_no=${encodeURIComponent(
          linkAdmissionNo.trim()
        )}`
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Lookup failed");
        return;
      }
      if (!data.found) {
        toast.error("No student found with that admission number");
        return;
      }
      setLinkResult(data.student);
    } catch {
      toast.error("Lookup failed");
    } finally {
      setLinkVerifying(false);
    }
  };

  const submitLink = async () => {
    if (!linkTarget || !linkResult) return;
    setLinkSubmitting(true);
    try {
      const res = await adminFetch("/api/students/link-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile_id: linkTarget.id,
          admission_no: linkAdmissionNo.trim(),
          relationship:
            linkTarget.role === "parent" ? linkRelationship : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to link account");
        return;
      }
      toast.success(
        data.alreadyLinked
          ? `Already linked to ${data.linked.student_name}`
          : `Linked ${linkTarget.full_name} to ${data.linked.student_name}`
      );
      setLinkDialogOpen(false);
      await fetchProfiles();
    } catch {
      toast.error("Failed to link account");
    } finally {
      setLinkSubmitting(false);
    }
  };

  const openTempPasswords = (ids: string[]) => {
    setTempPwdIds(ids);
    setTempPwdOpen(true);
  };

  // Accounts that have never set their own password. These are the ones whose
  // credentials nobody can look up any other way once the welcome email is out
  // of the picture, so they get a dedicated entry point.
  const pendingPasswordProfiles = profiles.filter(
    (p) => p.must_change_password
  );

  const tempPwdTargets: TempPasswordTarget[] = tempPwdIds
    .map((id) => profiles.find((p) => p.id === id))
    .filter((p): p is Profile => !!p)
    .map((p) => ({
      id: p.id,
      full_name: p.full_name,
      email: p.email,
      must_change_password: !!p.must_change_password,
    }));

  return (
    <div className="space-y-6">
      <div className="erp-page-bar">
        <div className="flex items-center gap-3">
          <div className="erp-page-icon">
            <Users className="h-4.5 w-4.5 text-gold-400" />
          </div>
          <div>
            <h1 className="erp-page-title">Users</h1>
            <p className="erp-page-subtitle">Manage accounts and registration requests</p>
          </div>
        </div>
        {activeTab !== "registrations" && (
          <div className="flex flex-wrap items-center gap-2">
            {pendingPasswordProfiles.length > 0 && (
              <Button
                variant="outline"
                onClick={() =>
                  openTempPasswords(pendingPasswordProfiles.map((p) => p.id))
                }
                title="Accounts that have never signed in and set a password"
              >
                <KeyRound className="h-4 w-4 mr-2" />
                Pending passwords ({pendingPasswordProfiles.length})
              </Button>
            )}
            <Button
              onClick={() => {
                resetForm();
                setDialogOpen(true);
              }}
              className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900 shadow-sm"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add User
            </Button>
          </div>
        )}
      </div>

      <LinkHealthPanel onChanged={fetchProfiles} />

      <div className="erp-table-container p-4 sm:p-6">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList variant="line" className="mb-6">
            <TabsTrigger value="all">
              All ({profiles.length})
            </TabsTrigger>
            <TabsTrigger value="admin">
              Admins ({profiles.filter((p) => p.role === "admin").length})
            </TabsTrigger>
            <TabsTrigger value="staff">
              Staff ({profiles.filter((p) => p.role === "staff").length})
            </TabsTrigger>
            <TabsTrigger value="teacher">
              Teachers ({profiles.filter((p) => p.role === "teacher").length})
            </TabsTrigger>
            <TabsTrigger value="student">
              Students ({profiles.filter((p) => p.role === "student").length})
            </TabsTrigger>
            <TabsTrigger value="parent">
              Parents ({profiles.filter((p) => p.role === "parent").length})
            </TabsTrigger>
            <TabsTrigger value="registrations">
              Registrations
              {regCounts.pending > 0 && (
                <span className="ml-1.5 inline-flex items-center justify-center bg-red-500 text-white text-[10px] font-bold rounded-full h-5 min-w-5 px-1.5">
                  {regCounts.pending}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          {/* User tabs */}
          {["all", "admin", "staff", "teacher", "student", "parent"].map((tab) => (
            <TabsContent key={tab} value={tab}>
              <SearchInput
                className="mb-6"
                placeholder="Search people…"
                hint="Search by name or email…"
                value={search}
                onValueChange={setSearch}
              />

              <SkeletonHandoff
                loading={loading}
                skeleton={<TableSkeleton columns={6} toolbar />}
              >
                {filteredProfiles.length === 0 ? (
                  <p className="text-center py-12 text-gray-500 dark:text-gray-400">
                    No users found.
                  </p>
                ) : (
                  <>
                  <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                    <TableFilterSummary
                      ctl={profileTable}
                      total={filteredProfiles.length}
                      shown={profileTable.rows.length}
                      className="mb-0 mr-auto"
              />
                    <TableExportButton
                      ctl={profileTable}
                      filename="user-accounts"
                      title="User Accounts"
                    />
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <SortFilterHead ctl={profileTable} col="full_name" />
                        <SortFilterHead ctl={profileTable} col="email" />
                        <SortFilterHead ctl={profileTable} col="role" />
                        <SortFilterHead ctl={profileTable} col="status" />
                        <SortFilterHead ctl={profileTable} col="created" />
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profileTable.rows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={6} className="py-10 text-center text-gray-500 dark:text-gray-400">
                            No users match the column filters.
                          </TableCell>
                        </TableRow>
                      )}
                      {profileTable.rows.map((profile) => (
                        <TableRow key={profile.id}>
                          <TableCell className="font-medium">
                            {profile.full_name}
                          </TableCell>
                          <TableCell className="text-gray-600 dark:text-gray-300">
                            {profile.email}
                          </TableCell>
                          <TableCell>
                            <Select
                              value={profile.role}
                              onValueChange={(val) => val && handleRoleChange(profile, val as UserRole)}
                            >
                              <SelectTrigger className="h-7 w-28 border-0 bg-transparent p-0 shadow-none focus:ring-0">
                                <Badge
                                  variant="secondary"
                                  className={`${roleBadgeColors[profile.role]} cursor-pointer`}
                                >
                                  {profile.role}
                                </Badge>
                              </SelectTrigger>
                              <SelectContent>
                                {ROLES.map((r) => (
                                  <SelectItem key={r} value={r}>
                                    {r.charAt(0).toUpperCase() + r.slice(1)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {profile.is_super_admin && (
                              <Badge
                                variant="secondary"
                                className="ml-1 bg-gold-100 text-gold-800 dark:bg-gold-900/30 dark:text-gold-300"
                                title="Can refund fee payments and approve refund requests"
                              >
                                Super
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="secondary"
                                className={
                                  profile.is_active
                                    ? "bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400"
                                    : "bg-gray-100 dark:bg-muted text-gray-500 dark:text-gray-400"
                                }
                              >
                                {profile.is_active ? "Active" : "Inactive"}
                              </Badge>
                              {profile.must_change_password && (
                                <Badge
                                  variant="secondary"
                                  className="bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400"
                                  title="This account is still on its temporary password"
                                >
                                  Temp password
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-gray-500 dark:text-gray-400">
                            {new Date(profile.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              {profile.must_change_password ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openTempPasswords([profile.id])}
                                  title="Show the temporary password so you can pass it on"
                                  className="border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-900/50 dark:text-amber-400 dark:hover:bg-amber-950/30"
                                >
                                  <Eye className="h-4 w-4 mr-1" />
                                  Password
                                </Button>
                              ) : null}
                              {profile.role === "admin" && canManageSuperAdmin && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleSuperAdminToggle(profile)}
                                  disabled={superBusyId === profile.id}
                                  title={
                                    profile.is_super_admin
                                      ? "Remove the right to refund fee payments and approve refund requests"
                                      : "Grant the right to refund fee payments and approve refund requests"
                                  }
                                >
                                  {superBusyId === profile.id ? (
                                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-4 w-4 mr-1" />
                                  )}
                                  {profile.is_super_admin ? "Revoke super admin" : "Super admin"}
                                </Button>
                              )}
                              {(profile.role === "staff" || profile.role === "teacher") && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setPermsTargetId(profile.id);
                                    setPermsTargetName(profile.full_name);
                                    setPermsDialogOpen(true);
                                  }}
                                >
                                  <KeyRound className="h-4 w-4 mr-1" />
                                  Permissions
                                </Button>
                              )}
                              {(profile.role === "student" || profile.role === "parent") && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openLinkDialog(profile)}
                                  title="Link this account to a student record by admission number"
                                >
                                  <Link2 className="h-4 w-4 mr-1" />
                                  {profile.role === "student" && profile.student_id
                                    ? "Re-link"
                                    : "Link record"}
                                </Button>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleResetPassword(profile)}
                                disabled={resettingId === profile.id}
                                title="Email them a set-password link and show you a temporary password to hand over — works even when email is not going out"
                              >
                                {resettingId === profile.id ? (
                                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                                ) : (
                                  <RotateCcwKey className="h-4 w-4 mr-1" />
                                )}
                                Reset password
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleDeactivate(profile)}
                              >
                                {profile.is_active ? "Deactivate" : "Activate"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleDelete(profile)}
                                aria-label="Delete user"
                                className="text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </>
                )}
              </SkeletonHandoff>
            </TabsContent>
          ))}

          {/* Registrations tab */}
          <TabsContent value="registrations">
            <SearchInput
              className="mb-6"
              placeholder="Search people…"
              hint="Search by name or email…"
              value={regSearch}
              onValueChange={setRegSearch}
            />

            <Tabs value={regSubTab} onValueChange={setRegSubTab}>
              <TabsList variant="line" className="mb-4">
                <TabsTrigger value="pending">
                  Pending ({regCounts.pending})
                </TabsTrigger>
                <TabsTrigger value="approved">
                  Approved ({regCounts.approved})
                </TabsTrigger>
                <TabsTrigger value="rejected">
                  Rejected ({regCounts.rejected})
                </TabsTrigger>
                <TabsTrigger value="all">
                  All ({regCounts.all})
                </TabsTrigger>
              </TabsList>

              {["pending", "approved", "rejected", "all"].map((tab) => (
                <TabsContent key={tab} value={tab}>
                  <SkeletonHandoff
                    loading={regLoading}
                    skeleton={<TableSkeleton columns={7} toolbar />}
                  >
                    {filteredRequests.length === 0 ? (
                      <p className="text-center py-12 text-gray-500 dark:text-gray-400">
                        No {tab === "all" ? "" : tab} registration requests found.
                      </p>
                    ) : (
                      <>
                      <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                        <TableFilterSummary
                          ctl={requestTable}
                          total={filteredRequests.length}
                          shown={requestTable.rows.length}
                          className="mb-0 mr-auto"
              />
                        <TableExportButton
                          ctl={requestTable}
                          filename="registration-requests"
                          title="Registration Requests"
                        />
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <SortFilterHead ctl={requestTable} col="full_name" />
                            <SortFilterHead ctl={requestTable} col="email" />
                            <SortFilterHead ctl={requestTable} col="phone" />
                            <SortFilterHead ctl={requestTable} col="role" />
                            <SortFilterHead ctl={requestTable} col="status" />
                            <SortFilterHead ctl={requestTable} col="submitted" />
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {requestTable.rows.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={7} className="py-10 text-center text-gray-500 dark:text-gray-400">
                                No requests match the column filters.
                              </TableCell>
                            </TableRow>
                          )}
                          {requestTable.rows.map((req) => (
                            <TableRow key={req.id}>
                              <TableCell className="font-medium">
                                {req.full_name}
                              </TableCell>
                              <TableCell className="text-gray-600 dark:text-gray-300">
                                {req.email}
                              </TableCell>
                              <TableCell className="text-gray-500 dark:text-gray-400">
                                {req.phone || "—"}
                              </TableCell>
                              <TableCell>
                                <Badge variant="secondary" className={regRoleBadgeColors[req.role]}>
                                  {req.role}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <Badge variant="secondary" className={regStatusBadgeColors[req.status]}>
                                  {req.status}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-gray-500 dark:text-gray-400">
                                {new Date(req.created_at).toLocaleDateString()}
                              </TableCell>
                              <TableCell className="text-right">
                                {req.status === "pending" ? (
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      size="sm"
                                      onClick={() => handleApprove(req.id, req.full_name)}
                                      disabled={processingIds.has(req.id)}
                                      className="bg-green-600 hover:bg-green-700 text-white"
                                    >
                                      {processingIds.has(req.id) ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <>
                                          <CheckCircle2 className="h-4 w-4 mr-1" />
                                          Approve
                                        </>
                                      )}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => openRejectDialog(req.id)}
                                      disabled={processingIds.has(req.id)}
                                      className="text-red-600 dark:text-red-400 border-red-200 hover:bg-red-50 dark:hover:bg-red-950/20"
                                    >
                                      <XCircle className="h-4 w-4 mr-1" />
                                      Reject
                                    </Button>
                                  </div>
                                ) : (
                                  <span className="text-xs text-gray-400">
                                    {req.reviewed_at
                                      ? new Date(req.reviewed_at).toLocaleDateString()
                                      : ""}
                                    {req.status === "rejected" && req.rejection_reason && (
                                      <span
                                        className="block text-red-400 mt-0.5 max-w-48 truncate"
                                        title={req.rejection_reason}
                                      >
                                        Reason: {req.rejection_reason}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      </>
                    )}
                  </SkeletonHandoff>
                </TabsContent>
              ))}
            </Tabs>
          </TabsContent>
        </Tabs>
      </div>

      {/* Password reset result — the one moment this credential is visible. */}
      <Dialog
        open={Boolean(resetResult)}
        onOpenChange={(open) => {
          if (!open) setResetResult(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-green-100 dark:bg-green-950/30 flex items-center justify-center">
                <ShieldCheck className="h-5 w-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <DialogTitle>Password reset</DialogTitle>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {resetResult?.name}
                  {resetResult?.email ? ` · ${resetResult.email}` : ""}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 p-4">
              <code className="flex-1 text-sm font-mono font-semibold text-navy-900 dark:text-white break-all">
                {resetResult?.password}
              </code>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  if (!resetResult) return;
                  navigator.clipboard.writeText(resetResult.password);
                  toast.success("Password copied");
                }}
                aria-label="Copy password"
                className="text-amber-700 dark:text-amber-400 hover:bg-amber-100"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>

            {resetResult?.emailDelivered && (
              <p className="text-xs text-green-700 dark:text-green-400">
                A link to set a new password was also emailed to them. The
                email does not contain this password.
              </p>
            )}
            {resetResult?.emailWarning && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {resetResult.emailWarning}
              </p>
            )}
            {resetResult?.flagWarning && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {resetResult.flagWarning}
              </p>
            )}

            <p className="text-xs text-gray-400 dark:text-gray-500">
              Copy this now — it is not stored and cannot be shown again. Their
              old password has already stopped working, and they will be asked
              to set their own the first time they log in.
            </p>

            <DialogFooter>
              <Button
                onClick={() => setResetResult(null)}
                className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900"
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add User Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          {generatedPassword ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-green-100 dark:bg-green-950/30 flex items-center justify-center">
                    <ShieldCheck className="h-5 w-5 text-green-600 dark:text-green-400" />
                  </div>
                  <div>
                    <DialogTitle>User Created Successfully</DialogTitle>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">The email didn&apos;t go out — hand over this temporary password</p>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 p-4">
                  <code className="flex-1 text-sm font-mono font-semibold text-navy-900 dark:text-white">
                    {generatedPassword}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedPassword);
                      toast.success("Password copied");
                    }}
                    aria-label="Copy password"
                    className="text-amber-700 dark:text-amber-400 hover:bg-amber-100"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  The user will be asked to set their own password on first login.
                </p>
                <DialogFooter>
                  <Button
                    onClick={() => {
                      resetForm();
                      setDialogOpen(false);
                    }}
                    className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900"
                  >
                    Done
                  </Button>
                </DialogFooter>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-navy-900 flex items-center justify-center">
                    <UserPlus className="h-5 w-5 text-gold-400" />
                  </div>
                  <div>
                    <DialogTitle>Add New User</DialogTitle>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">Create a new account for the ERP portal</p>
                  </div>
                </div>
              </DialogHeader>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="erp-form-group">
                    <Label htmlFor="fullName">Full Name</Label>
                    <Input
                      id="fullName"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter full name"
                      required
                      className="h-10"
                    />
                  </div>
                  <div className="erp-form-group">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="user@example.com"
                      required
                      className="h-10"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="erp-form-group">
                    <Label htmlFor="phone">Phone (optional)</Label>
                    <Input
                      id="phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Phone number"
                      className="h-10"
                    />
                  </div>
                  <div className="erp-form-group">
                    <Label>Role</Label>
                    <Select value={role} onValueChange={(val) => val && setRole(val as UserRole)}>
                      <SelectTrigger className="w-full h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r.charAt(0).toUpperCase() + r.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="erp-form-group">
                  <Label htmlFor="password">
                    Temporary password (optional)
                  </Label>
                  <Input
                    id="password"
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Leave blank — they set their own from the email"
                    minLength={MIN_PASSWORD_LENGTH}
                    className="h-10"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Either way they are emailed a link to set their own password.
                    Fill this in only to hand a password over in person (at least{" "}
                    {MIN_PASSWORD_LENGTH} characters); they must change it at first login.
                  </p>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900"
                  >
                    {submitting && (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    )}
                    Create User
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Reject Reason Dialog */}
      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Registration</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-gray-500">
              Optionally provide a reason for rejecting this registration. The applicant will be notified via email.
            </p>
            <Input
              placeholder="Reason for rejection (optional)"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="h-10"
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setRejectDialogOpen(false)}>
                Cancel
              </Button>
              <HoldButton onConfirm={handleReject}>Reject Registration</HoldButton>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Link Account → Student Record Dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-navy-900 flex items-center justify-center">
                <Link2 className="h-5 w-5 text-gold-400" />
              </div>
              <div>
                <DialogTitle>Link to student record</DialogTitle>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {linkTarget
                    ? `Connect ${linkTarget.full_name} (${linkTarget.role}) to a student by admission number`
                    : ""}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            <div className="erp-form-group">
              <Label htmlFor="linkAdmission">Admission number</Label>
              <div className="flex gap-2">
                <Input
                  id="linkAdmission"
                  value={linkAdmissionNo}
                  onChange={(e) => {
                    setLinkAdmissionNo(e.target.value);
                    setLinkResult(null);
                  }}
                  placeholder="e.g. NKPS-1023"
                  className="h-10"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      verifyAdmission();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={verifyAdmission}
                  disabled={linkVerifying || !linkAdmissionNo.trim()}
                >
                  {linkVerifying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    "Verify"
                  )}
                </Button>
              </div>
            </div>

            {linkResult && (
              <div className="rounded-xl border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/20 p-3">
                <p className="text-sm font-semibold text-navy-900 dark:text-white">
                  {linkResult.full_name}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {linkResult.admission_no}
                  {linkResult.class_label ? ` · ${linkResult.class_label}` : ""}
                  {!linkResult.is_active ? " · (inactive)" : ""}
                </p>
              </div>
            )}

            {linkTarget?.role === "parent" && (
              <div className="erp-form-group">
                <Label>Relationship</Label>
                <Select
                  value={linkRelationship}
                  onValueChange={(v) =>
                    v && setLinkRelationship(v as "father" | "mother" | "guardian")
                  }
                >
                  <SelectTrigger className="w-full h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="father">Father</SelectItem>
                    <SelectItem value="mother">Mother</SelectItem>
                    <SelectItem value="guardian">Guardian</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setLinkDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={submitLink}
                disabled={!linkResult || linkSubmitting}
                className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900"
              >
                {linkSubmitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Link account
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Editor Permissions Dialog */}
      <TempPasswordDialog
        open={tempPwdOpen}
        onOpenChange={(open) => {
          setTempPwdOpen(open);
          if (!open) setTempPwdIds([]);
        }}
        targets={tempPwdTargets}
        onChanged={fetchProfiles}
      />

      <EditorPermissionsDialog
        open={permsDialogOpen}
        onOpenChange={(open) => {
          setPermsDialogOpen(open);
          if (!open) {
            setPermsTargetId(null);
            setPermsTargetName("");
          }
        }}
        editorId={permsTargetId}
        editorName={permsTargetName}
      />

      {/* Approved, but the set-password email failed: the passwords to hand over */}
      <Dialog
        open={fallbackPasswords.length > 0}
        onOpenChange={(open) => {
          if (!open) setFallbackPasswords([]);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-green-100 dark:bg-green-950/30 flex items-center justify-center">
                <ShieldCheck className="h-5 w-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <DialogTitle>
                  {fallbackPasswords.length === 1
                    ? "Registration Approved"
                    : `${fallbackPasswords.length} Registrations Approved`}
                </DialogTitle>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {fallbackPasswords.length === 1
                    ? `Account created for ${fallbackPasswords[0].name}`
                    : "Accounts created"}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              The set-password email couldn&apos;t be sent. Share each temporary password with its owner directly — they are not shown again once this closes.
            </p>
            {fallbackPasswords.map((f) => (
              <div
                key={f.id}
                className="rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 p-3"
              >
                <p className="text-xs text-gray-600 dark:text-gray-300 mb-1">
                  <span className="font-medium">{f.name}</span>
                  {f.email ? ` · ${f.email}` : ""}
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-sm font-mono font-semibold text-navy-900 dark:text-white break-all">
                    {f.password}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      navigator.clipboard.writeText(f.password);
                      toast.success(`Password for ${f.name} copied`);
                    }}
                    aria-label={`Copy password for ${f.name}`}
                    className="text-amber-700 dark:text-amber-400 hover:bg-amber-100"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Each user will be asked to set their own password on first login.
            </p>
            <DialogFooter>
              <Button
                onClick={() => setFallbackPasswords([])}
                className="bg-navy-900 hover:bg-navy-800 text-white dark:bg-gold-500 dark:hover:bg-gold-400 dark:text-navy-900"
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
