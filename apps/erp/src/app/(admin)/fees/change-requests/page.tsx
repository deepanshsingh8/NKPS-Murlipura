"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { adminFetch } from "@nkps/shared/lib/admin-api";
import { Button } from "@nkps/shared/components/ui/button";
import { confirmAction } from "@nkps/shared/components/ui/confirm-action";
import { GlideIndicator } from "@nkps/shared/components/ui/glide-indicator";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { Badge } from "@nkps/shared/components/ui/badge";
import { Checkbox } from "@nkps/shared/components/ui/checkbox";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@nkps/shared/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@nkps/shared/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import {
  TablePaginationBar,
  useTablePagination,
} from "@nkps/shared/components/ui/data-table";
import { cn } from "@nkps/shared/lib/utils";
import {
  Loader2,
  Inbox,
  Check,
  X,
  RotateCcw,
  AlertTriangle,
  LayoutList,
  Rows3,
} from "lucide-react";
import { toast } from "sonner";
import {
  type EntityLabels,
  describeSubject,
  fieldLabel,
  formatCurrency,
  formatFieldValue,
  visibleFields,
} from "@/lib/change-request-display";
import {
  type WaiverRequestVerdict,
  describeVerdict,
  duplicateRejectNote,
  isRefundRequest,
  verdictBadge,
  verdictBlocksApproval,
  verdictIsDuplicate,
} from "@/lib/fee-change-requests";

type RequestStatus = "pending" | "approved" | "rejected" | "cancelled";

interface ChangeRequest {
  id: string;
  target_table: string;
  target_id: string | null;
  action: "insert" | "update" | "delete";
  current_snapshot: Record<string, unknown> | null;
  proposed_changes: Record<string, unknown>;
  reason: string;
  status: RequestStatus;
  requested_by: string;
  requested_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  requested_by_name: string | null;
  reviewed_by_name: string | null;
}

interface RequestDetail {
  request: ChangeRequest;
  live_row: Record<string, unknown> | null;
  /** id → display name for every foreign key in the request. */
  entity_labels: EntityLabels;
}

const STATUS_TABS: Array<{ value: RequestStatus; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

// Who closed the request, in words: the reviewer on approve/reject, the
// requester or an admin on cancel. Null while it is still pending.
const REVIEW_VERB: Record<RequestStatus, string | null> = {
  pending: null,
  approved: "Approved by",
  rejected: "Rejected by",
  cancelled: "Cancelled by",
};

function reviewedLine(r: ChangeRequest): string | null {
  const verb = REVIEW_VERB[r.status];
  if (!verb) return null;
  // reviewed_by goes null only if that profile was deleted (ON DELETE SET NULL).
  const who = r.reviewed_by_name ?? (r.reviewed_by ? "Unknown" : "a removed user");
  return `${verb} ${who}`;
}

const STATUS_COLORS: Record<RequestStatus, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  approved: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  cancelled: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

// Red where Approve cannot succeed and the request should go; amber where it
// needs a decision (one of two twins, or a discount the ledger has outgrown).
const VERDICT_BADGE_COLORS: Record<WaiverRequestVerdict["kind"], string> = {
  ok: "",
  duplicate_applied:
    "border-red-300 text-red-700 dark:border-red-700 dark:text-red-300",
  invalid: "border-red-300 text-red-700 dark:border-red-700 dark:text-red-300",
  duplicate_pending:
    "border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300",
  exceeds_outstanding:
    "border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300",
};

// Requests sent per bulk call. The route accepts up to 50, but it re-checks
// and applies each one in turn, so a page of 100 goes as ten calls of ten:
// the button can count its way through them, and no single call comes near a
// serverless function's time limit.
const BULK_CHUNK = 10;

// Detailed: one card per request, reason and all. Compact: one table row per
// request, so a page of 50 fits in a couple of screens and can be read down
// before ticking. Remembered per browser.
type ListView = "detailed" | "compact";
const VIEW_STORAGE_KEY = "nkps.fee-change-requests.view";

type BulkResult = {
  id: string;
  ok: boolean;
  error?: string;
  verdict?: WaiverRequestVerdict;
};

function formatTimestamp(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return ts;
  }
}

function summarizeProposedChanges(
  action: "insert" | "update" | "delete",
  proposed: Record<string, unknown>,
  labels: EntityLabels
): string {
  if (action === "delete") return "Delete this payment record";
  if (action === "insert") {
    const amt = Number(proposed.waiver_amount);
    return proposed.payment_method === "waiver"
      ? `New waiver: ${Number.isNaN(amt) ? "—" : formatCurrency(amt)}`
      : "Add a new payment record";
  }
  const keys = visibleFields(Object.keys(proposed));
  if (keys.length === 0) return "—";
  return keys
    .map((k) => `${fieldLabel(k)}: ${formatFieldValue(k, proposed[k], labels)}`)
    .join(" · ");
}

/** "Riya Sharma (NKPS/019) · Tuition Fee · 2026-27", skipping what is absent. */
function subjectLine(
  sources: Array<Record<string, unknown> | null | undefined>,
  labels: EntityLabels
): string | null {
  const { student, feeHead, session } = describeSubject(sources, labels);
  const parts = [student, feeHead, session].filter(
    (p): p is string => typeof p === "string" && p.length > 0
  );
  return parts.length > 0 ? parts.join(" · ") : null;
}

export default function FeeChangeRequestsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [userRole, setUserRole] = useState<"admin" | "editor" | null>(null);
  // Super admins (migration 135) are the only reviewers of refund requests.
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [listLabels, setListLabels] = useState<EntityLabels>({});
  // Request id → whether a pending discount can actually be approved. Filled
  // by the list call, and updated in place when an approve comes back
  // refused, so the reason stays on the request rather than in a toast.
  const [verdicts, setVerdicts] = useState<Record<string, WaiverRequestVerdict>>({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<RequestStatus>("pending");
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewNotes, setReviewNotes] = useState("");
  // Pending requests ticked for a bulk approve / reject. Kept across page
  // changes, so a reviewer can work through page 1, tick, move on, and approve
  // the lot; cleared whenever the list reloads.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // How far a bulk run has got, for the button label.
  const [bulkProgress, setBulkProgress] = useState<{
    action: "approve" | "reject";
    done: number;
    total: number;
  } | null>(null);
  const [view, setView] = useState<ListView>("detailed");

  // Read after mount, not in the state initialiser: the server render has no
  // storage, and a different first paint on the client is a hydration error.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
    } catch {
      // Storage blocked (private window, site data off) — keep the default.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from storage after mount
    if (saved === "compact" || saved === "detailed") setView(saved);
  }, []);

  const changeView = (next: ListView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Not remembered — the view still changes for this visit.
    }
  };

  // 50 a page by default — the size the fee office asked to review at once.
  // The bar under the list offers 10, 20, 40, 50 and 100. A new tab starts on
  // page 1.
  const pagination = useTablePagination(requests, {
    defaultPageSize: 50,
    resetKey: activeTab,
  });
  const pageRows = pagination.pageRows;

  // Load caller identity once. Drives admin vs editor branching for the
  // approve/reject/cancel action set.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || cancelled) return;
      setUserId(user.id);
      const { data } = await supabase
        .from("profiles")
        .select("role, is_super_admin")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;
      setUserRole(data?.role === "admin" ? "admin" : "editor");
      setIsSuperAdmin(data?.role === "admin" && data?.is_super_admin === true);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const fetchList = useCallback(
    async (status: RequestStatus) => {
      setLoading(true);
      try {
        const res = await adminFetch(
          `/api/fees/change-requests?status=${status}`
        );
        const data = await res.json();
        if (!res.ok) {
          toast.error(data.error ?? "Failed to load change requests");
          setRequests([]);
          setListLabels({});
          setVerdicts({});
          return;
        }
        setRequests(data.requests ?? []);
        setListLabels(data.entity_labels ?? {});
        setVerdicts(data.verdicts ?? {});
        setSelected(new Set());
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (userRole === null) return;
    fetchList(activeTab);
  }, [userRole, activeTab, fetchList]);

  const openDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setReviewNotes("");
    try {
      const res = await adminFetch(`/api/fees/change-requests/${id}`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to load request");
        return;
      }
      setDetail(data);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const doAction = useCallback(
    async (
      id: string,
      action: "approve" | "reject" | "cancel",
      notesOverride?: string
    ) => {
      setSubmitting(true);
      try {
        const res = await adminFetch(
          `/api/fees/change-requests/${id}/${action}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ review_notes: notesOverride ?? reviewNotes }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          // A refused discount comes back with its verdict: pin it to the
          // request so the dialog explains it and offers the right action.
          if (data.verdict) {
            setVerdicts((prev) => ({ ...prev, [id]: data.verdict }));
          }
          toast.error(data.error ?? `Failed to ${action} request`, {
            duration: data.verdict ? 10000 : undefined,
          });
          return;
        }
        toast.success(
          action === "approve"
            ? "Request approved — change applied."
            : action === "reject"
              ? "Request rejected."
              : "Request cancelled."
        );
        setDetail(null);
        setReviewNotes("");
        fetchList(activeTab);
      } finally {
        setSubmitting(false);
      }
    },
    [reviewNotes, activeTab, fetchList]
  );

  const isAdminCaller = userRole === "admin";
  // Can this caller approve or reject this request? Admins, and for a refund
  // a super admin — the same rule the routes apply.
  const reviewable = (r: ChangeRequest) =>
    isAdminCaller &&
    r.status === "pending" &&
    (isSuperAdmin || !isRefundRequest(r.action, r.proposed_changes));
  // Approvable in bulk: nothing on record says approving would fail, and it
  // is not the younger of two identical requests.
  const isApprovable = (r: ChangeRequest) =>
    reviewable(r) &&
    !verdictBlocksApproval(verdicts[r.id]) &&
    verdicts[r.id]?.kind !== "duplicate_pending";
  const approvableIds = requests.filter(isApprovable).map((r) => r.id);
  const pageApprovableIds = pageRows.filter(isApprovable).map((r) => r.id);
  const duplicateIds = requests
    .filter((r) => reviewable(r) && verdictIsDuplicate(verdicts[r.id]))
    .map((r) => r.id);

  // The page checkbox reads ticked when every approvable request on the page
  // is, and half-ticked when only some are.
  const pageSelectedCount = pageApprovableIds.filter((id) => selected.has(id)).length;
  const allPageSelected =
    pageApprovableIds.length > 0 && pageSelectedCount === pageApprovableIds.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;
  const pageIdSet = new Set(pageRows.map((r) => r.id));
  const selectedOffPage = Array.from(selected).filter((id) => !pageIdSet.has(id)).length;

  const toggleSelected = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // Tick or untick every approvable request on the page in view, leaving
  // anything ticked on other pages as it was.
  const setPageSelected = (on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of pageApprovableIds) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const runBulk = async (action: "approve" | "reject") => {
    // Oldest first, as the queue was filed: of two identical discounts the
    // earlier one is applied and the later is refused as its duplicate —
    // the same pair the inbox flags — whatever order they were ticked in.
    const filedAt = new Map(requests.map((r) => [r.id, r.requested_at]));
    const ids = Array.from(selected)
      .filter((id) => filedAt.has(id))
      .sort(
        (a, b) =>
          (filedAt.get(a) ?? "").localeCompare(filedAt.get(b) ?? "") ||
          a.localeCompare(b)
      );
    if (ids.length === 0) return;
    const verb = action === "approve" ? "Approve and apply" : "Reject";
    const offPage = ids.filter((id) => !pageIdSet.has(id)).length;
    if (
      !(await confirmAction({
        title: `${verb} ${ids.length} request${ids.length === 1 ? "" : "s"}?`,
        description: `${
          offPage > 0
            ? `${offPage} of them ${offPage === 1 ? "is" : "are"} on other pages. `
            : ""
        }${
          action === "approve"
            ? "Each one is checked again before it is applied."
            : "The requester sees each rejection and its note."
        }`,
        confirmLabel: `${verb} ${ids.length}`,
        // A rejected request can't be put back in the queue, only filed again.
        hold: action === "reject",
      }))
    ) {
      return;
    }
    // A duplicate is rejected with the note the single "Reject as duplicate"
    // would have written.
    const notes: Record<string, string> = {};
    if (action === "reject") {
      for (const id of ids) {
        if (verdictIsDuplicate(verdicts[id])) notes[id] = duplicateRejectNote(verdicts[id]);
      }
    }
    setBulkBusy(true);
    const results: BulkResult[] = [];
    // Set when a whole call is refused (signed out, server error): the calls
    // after it would be refused the same way, so the run stops there.
    let halted: string | null = null;
    try {
      for (let i = 0; i < ids.length; i += BULK_CHUNK) {
        const chunk = ids.slice(i, i + BULK_CHUNK);
        setBulkProgress({ action, done: i, total: ids.length });
        const chunkNotes: Record<string, string> = {};
        for (const id of chunk) if (notes[id]) chunkNotes[id] = notes[id];
        let res: Response;
        let data: { error?: string; results?: BulkResult[] };
        try {
          res = await adminFetch("/api/fees/change-requests/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, ids: chunk, notes: chunkNotes }),
          });
          data = await res.json().catch(() => ({}));
        } catch {
          halted = "the connection dropped";
          break;
        }
        if (!res.ok) {
          halted = data.error ?? `the server refused to ${action} them`;
          break;
        }
        results.push(...(data.results ?? []));
      }

      const done = results.filter((r) => r.ok).length;
      const failed = results.filter((r) => !r.ok);
      if (done > 0) {
        toast.success(
          `${done} request${done === 1 ? "" : "s"} ${action === "approve" ? "approved and applied" : "rejected"}.`
        );
      }
      if (failed.length > 0) {
        toast.error(
          `${failed.length} could not be ${action === "approve" ? "approved" : "rejected"}: ${failed
            .slice(0, 3)
            .map((f) => f.error)
            .join(" · ")}${failed.length > 3 ? " …" : ""}`,
          { duration: 12000 }
        );
      }
      if (halted) {
        const untouched = ids.length - results.length;
        toast.error(
          `Stopped with ${untouched} request${untouched === 1 ? "" : "s"} not yet ${
            action === "approve" ? "approved" : "rejected"
          }: ${halted}. They are still pending.`,
          { duration: 12000 }
        );
      }
      // Reload even after a partial run: what went through has left the
      // queue, and what did not comes back with a fresh verdict.
      fetchList(activeTab);
    } finally {
      setBulkBusy(false);
      setBulkProgress(null);
    }
  };

  // Counts finished requests only, so the label never claims more than has
  // actually gone through.
  const bulkLabel = (action: "approve" | "reject", idle: string) =>
    bulkProgress?.action === action
      ? `${action === "approve" ? "Approving" : "Rejecting"}… ${bulkProgress.done}/${bulkProgress.total}`
      : idle;

  const renderTable = () => (
    <SkeletonHandoff
      loading={loading}
      skeleton={
        <RequestsSkeleton
          compact={view === "compact"}
          bulkBar={activeTab === "pending" && isAdminCaller}
        />
      }
    >
      {renderRequests}
    </SkeletonHandoff>
  );

  const renderRequests = () => {
    if (requests.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-16 text-gray-500 dark:text-gray-400">
          <Inbox className="h-10 w-10 mb-2 opacity-50" />
          <p className="text-sm">No {activeTab} requests.</p>
        </div>
      );
    }
    const showBulk = activeTab === "pending" && isAdminCaller;
    const multiPage = pagination.pageCount > 1;
    return (
      <div className="space-y-2">
        {showBulk && (
          // Pinned while scrolling on a desktop, so "Approve selected" is in
          // reach at row 50. Not on a phone, where the bar wraps to three
          // lines and would cover half the screen.
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-gray-50 dark:bg-muted px-3 py-2 lg:sticky lg:top-0 lg:z-10 lg:shadow-sm">
            <label className="flex min-h-11 sm:min-h-8 items-center gap-2 pr-1 text-sm text-gray-700 dark:text-gray-200 cursor-pointer select-none">
              <Checkbox
                checked={allPageSelected}
                indeterminate={somePageSelected}
                onCheckedChange={(v) => setPageSelected(Boolean(v))}
                disabled={bulkBusy || pageApprovableIds.length === 0}
              />
              {multiPage ? "Select approvable on this page" : "Select all approvable"} (
              {pageApprovableIds.length})
            </label>
            {multiPage && (
              <Button
                variant="outline"
                size="sm"
                disabled={bulkBusy || approvableIds.length === 0}
                onClick={() => setSelected(new Set(approvableIds))}
                title="Tick every request that can be approved as it stands, on every page"
              >
                Every page ({approvableIds.length})
              </Button>
            )}
            {duplicateIds.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                disabled={bulkBusy}
                onClick={() => setSelected(new Set(duplicateIds))}
                title="Tick every request flagged as a duplicate, on every page"
              >
                Select duplicates ({duplicateIds.length})
              </Button>
            )}
            {selected.size > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={bulkBusy}
                onClick={() => setSelected(new Set())}
              >
                Clear
              </Button>
            )}
            <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">
              {selected.size} selected
              {selectedOffPage > 0 && ` · ${selectedOffPage} on other pages`}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy || selected.size === 0}
              onClick={() => runBulk("reject")}
              className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
            >
              {bulkProgress?.action === "reject" ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <X className="h-4 w-4 mr-1" />
              )}
              {bulkLabel("reject", "Reject selected")}
            </Button>
            <Button
              size="sm"
              disabled={bulkBusy || selected.size === 0}
              onClick={() => runBulk("approve")}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              {bulkProgress?.action === "approve" ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <Check className="h-4 w-4 mr-1" />
              )}
              {bulkLabel("approve", "Approve selected")}
            </Button>
          </div>
        )}
        {view === "compact"
          ? renderCompact(showBulk)
          : pageRows.map((r) => (
          <Card
            key={r.id}
            className="cursor-pointer hover:border-navy-300 dark:hover:border-navy-700 transition-colors"
            onClick={() => openDetail(r.id)}
          >
            <CardContent className="py-3 px-4 flex items-start justify-between gap-4">
              {activeTab === "pending" && reviewable(r) && (
                // Ticking must not open the request.
                <div
                  className="pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={selected.has(r.id)}
                    onCheckedChange={(v) => toggleSelected(r.id, Boolean(v))}
                    aria-label="Select this request"
                    disabled={bulkBusy}
                  />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <Badge
                    variant="outline"
                    className="text-[10px] uppercase tracking-wide"
                  >
                    {r.action}
                  </Badge>
                  <Badge className={`text-[10px] ${STATUS_COLORS[r.status]}`}>
                    {r.status}
                  </Badge>
                  {r.status === "pending" &&
                    isRefundRequest(r.action, r.proposed_changes) && (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300"
                      >
                        Needs super admin
                      </Badge>
                    )}
                  {r.status === "pending" && verdictBadge(verdicts[r.id]) && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${VERDICT_BADGE_COLORS[verdicts[r.id].kind]}`}
                    >
                      {verdictBadge(verdicts[r.id])}
                    </Badge>
                  )}
                  <span className="text-xs text-gray-500">
                    {r.target_table === "fee_payments" ? "Payment" : r.target_table}
                  </span>
                </div>
                {subjectLine([r.proposed_changes, r.current_snapshot], listLabels) && (
                  <p className="text-sm font-medium text-navy-900 dark:text-white truncate">
                    {subjectLine([r.proposed_changes, r.current_snapshot], listLabels)}
                  </p>
                )}
                <p className="text-sm text-gray-900 dark:text-gray-100 truncate">
                  {summarizeProposedChanges(r.action, r.proposed_changes, listLabels)}
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 line-clamp-2">
                  <span className="font-medium">Reason:</span> {r.reason}
                </p>
              </div>
              <div className="text-right text-xs text-gray-500 dark:text-gray-400 shrink-0">
                <div>{r.requested_by_name ?? "Unknown"}</div>
                <div>{formatTimestamp(r.requested_at)}</div>
                {reviewedLine(r) && (
                  <div className="mt-1 font-medium text-gray-700 dark:text-gray-300">
                    {reviewedLine(r)}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
        <TablePaginationBar ctl={pagination} noun="requests" />
      </div>
    );
  };

  // One row per request: what it is about, what it changes, why, and who
  // filed it — enough to check a page of 50 by reading down it. Click a row
  // for the full diff, exactly as with a card.
  const renderCompact = (showBulk: boolean) => (
    <div className="rounded-lg border bg-white dark:bg-card">
      <Table resizable={false}>
        <TableHeader>
          <TableRow>
            {showBulk && (
              <TableHead className="w-10">
                <Checkbox
                  checked={allPageSelected}
                  indeterminate={somePageSelected}
                  onCheckedChange={(v) => setPageSelected(Boolean(v))}
                  disabled={bulkBusy || pageApprovableIds.length === 0}
                  aria-label="Select every approvable request on this page"
                />
              </TableHead>
            )}
            <TableHead>Request</TableHead>
            <TableHead>Change</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>Filed</TableHead>
            {activeTab !== "pending" && <TableHead>Outcome</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.map((r) => {
            const subject = subjectLine(
              [r.proposed_changes, r.current_snapshot],
              listLabels
            );
            const summary = summarizeProposedChanges(
              r.action,
              r.proposed_changes,
              listLabels
            );
            const badge = r.status === "pending" ? verdictBadge(verdicts[r.id]) : null;
            const outcome = reviewedLine(r);
            return (
              <TableRow
                key={r.id}
                tabIndex={0}
                onClick={() => openDetail(r.id)}
                onKeyDown={(e) => {
                  // Enter on the row itself, not bubbling up from its checkbox.
                  if (e.key === "Enter" && e.target === e.currentTarget) {
                    openDetail(r.id);
                  }
                }}
                data-state={selected.has(r.id) ? "selected" : undefined}
                className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-500"
              >
                {showBulk && (
                  // Ticking must not open the request.
                  <TableCell className="w-10" onClick={(e) => e.stopPropagation()}>
                    {reviewable(r) && (
                      <Checkbox
                        checked={selected.has(r.id)}
                        onCheckedChange={(v) => toggleSelected(r.id, Boolean(v))}
                        aria-label="Select this request"
                        disabled={bulkBusy}
                      />
                    )}
                  </TableCell>
                )}
                <TableCell className="max-w-[20rem] py-2">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                      {r.action}
                    </Badge>
                    {r.status === "pending" &&
                      isRefundRequest(r.action, r.proposed_changes) && (
                        <Badge
                          variant="outline"
                          className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300"
                        >
                          Needs super admin
                        </Badge>
                      )}
                    {badge && (
                      <Badge
                        variant="outline"
                        className={cn("text-[10px]", VERDICT_BADGE_COLORS[verdicts[r.id].kind])}
                      >
                        {badge}
                      </Badge>
                    )}
                  </div>
                  <div
                    className="mt-0.5 truncate font-medium text-navy-900 dark:text-white"
                    title={subject ?? undefined}
                  >
                    {subject ?? (r.target_table === "fee_payments" ? "Payment" : r.target_table)}
                  </div>
                </TableCell>
                <TableCell className="max-w-[16rem] truncate py-2" title={summary}>
                  {summary}
                </TableCell>
                <TableCell
                  className="max-w-[16rem] truncate py-2 text-gray-600 dark:text-gray-400"
                  title={r.reason}
                >
                  {r.reason}
                </TableCell>
                <TableCell className="py-2 text-xs text-gray-500 dark:text-gray-400">
                  <div>{r.requested_by_name ?? "Unknown"}</div>
                  <div>{formatTimestamp(r.requested_at)}</div>
                </TableCell>
                {activeTab !== "pending" && (
                  <TableCell className="py-2 text-xs text-gray-500 dark:text-gray-400">
                    {outcome && (
                      <div className="font-medium text-gray-700 dark:text-gray-300">
                        {outcome}
                      </div>
                    )}
                    <div>{formatTimestamp(r.reviewed_at)}</div>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  const isAdmin = userRole === "admin";
  const detailReq = detail?.request;
  const detailIsRefund = detailReq
    ? isRefundRequest(detailReq.action, detailReq.proposed_changes)
    : false;
  // Approve/Reject: any admin for edits, deletes and waivers; a super admin
  // for refunds. The routes enforce the same rule.
  const canReview = isAdmin && (isSuperAdmin || !detailIsRefund);
  // Will Approve work on this discount? Only pending requests carry one.
  const detailVerdict =
    detailReq && detailReq.status === "pending" ? verdicts[detailReq.id] : undefined;
  const detailVerdictText = describeVerdict(detailVerdict);
  const approveBlocked = verdictBlocksApproval(detailVerdict);
  const detailLabels = detail?.entity_labels ?? {};
  const detailSubject = detailReq
    ? subjectLine(
        [detailReq.proposed_changes, detailReq.current_snapshot, detail?.live_row],
        detailLabels
      )
    : null;

  // Drift detection — flag when the live row no longer matches what the
  // editor saw at request time. The admin should refresh and decide.
  // Restricted to the columns the reviewer can actually see: `updated_at`
  // moves on every write, so counting it reported drift on rows where
  // nothing meaningful had changed.
  const driftKeys = useMemo(() => {
    if (!detail || !detail.live_row) return [] as string[];
    const snap = (detail.request.current_snapshot ?? {}) as Record<string, unknown>;
    const live = detail.live_row;
    const keys = visibleFields(
      new Set<string>([...Object.keys(snap), ...Object.keys(live)])
    );
    return keys.filter(
      (k) => JSON.stringify(snap[k]) !== JSON.stringify(live[k])
    );
  }, [detail]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-heading font-semibold text-navy-900 dark:text-white">
          Fee Change Requests
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
          {isAdmin
            ? "Proposals to modify recorded fee payments — editor edits, deletes and waivers, and every refund. Approve to apply the change, reject to leave the original record untouched. Refunds are reviewed by a super admin."
            : "Your requests to modify recorded fee payments. An admin reviews each request — a super admin for refunds — before any change applies."}
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as RequestStatus)}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <TabsList variant="line">
            {STATUS_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div
            role="group"
            aria-label="List layout"
            className="relative isolate inline-flex rounded-lg border border-gray-200 dark:border-border p-0.5"
          >
            <GlideIndicator
              activeKey={view}
              className="rounded-md bg-navy-900 dark:bg-white"
            />
            {(
              [
                { value: "detailed", label: "Detailed", Icon: LayoutList },
                { value: "compact", label: "Compact", Icon: Rows3 },
              ] as const
            ).map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => changeView(value)}
                aria-pressed={view === value}
                data-glide-active={view === value || undefined}
                className={cn(
                  "inline-flex h-11 sm:h-8 items-center gap-1.5 rounded-md px-3 text-sm transition-colors",
                  view === value
                    ? "text-white dark:text-navy-900"
                    : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-muted"
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
        {STATUS_TABS.map((t) => (
          <TabsContent key={t.value} value={t.value}>
            {renderTable()}
          </TabsContent>
        ))}
      </Tabs>

      <Dialog
        open={detail !== null || detailLoading}
        onOpenChange={(open) => {
          if (!open) {
            setDetail(null);
            setReviewNotes("");
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Change Request</DialogTitle>
          </DialogHeader>
          {detailLoading || !detailReq ? (
            <div className="flex items-center justify-center py-12 text-gray-500">
              <Loader2 className="h-5 w-5 mr-2 animate-spin" /> Loading…
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="uppercase">
                  {detailReq.action}
                </Badge>
                <Badge className={STATUS_COLORS[detailReq.status]}>
                  {detailReq.status}
                </Badge>
                <span className="text-xs text-gray-500">
                  Filed by {detailReq.requested_by_name ?? "Unknown"} ·{" "}
                  {formatTimestamp(detailReq.requested_at)}
                </span>
              </div>

              {reviewedLine(detailReq) && (
                <p className="-mt-2 text-xs text-gray-700 dark:text-gray-300">
                  <span className="font-medium">{reviewedLine(detailReq)}</span>
                  {detailReq.reviewed_at && (
                    <> · {formatTimestamp(detailReq.reviewed_at)}</>
                  )}
                </p>
              )}

              {detailSubject && (
                <div className="rounded-md border bg-gray-50 dark:bg-muted/40 px-3 py-2">
                  <h3 className="text-xs uppercase tracking-wide text-gray-500">
                    {detailReq.action === "insert" ? "Waiver for" : "Payment for"}
                  </h3>
                  <p className="text-sm font-medium text-navy-900 dark:text-white mt-0.5">
                    {detailSubject}
                  </p>
                </div>
              )}

              {driftKeys.length > 0 && (
                <div className="rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium">Row drifted since this request was filed.</p>
                    <p className="mt-1">
                      {driftKeys.length} field{driftKeys.length === 1 ? "" : "s"}{" "}
                      changed: {driftKeys.map(fieldLabel).join(", ")}. Approving will
                      overwrite the live values with the proposed ones. Refresh to
                      re-check.
                    </p>
                  </div>
                </div>
              )}

              {detailVerdict && detailVerdictText && (
                <div
                  className={
                    approveBlocked
                      ? "rounded-md border border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/20 px-3 py-2 text-xs text-red-900 dark:text-red-200 flex gap-2"
                      : "rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex gap-2"
                  }
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium">{verdictBadge(detailVerdict)}</p>
                    <p className="mt-1">{detailVerdictText}</p>
                    {!isAdmin && verdictIsDuplicate(detailVerdict) && (
                      <p className="mt-1">You can cancel this request yourself.</p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs uppercase tracking-wide text-gray-500 mb-1">Reason</h3>
                <p className="text-sm whitespace-pre-wrap">{detailReq.reason}</p>
              </div>

              {detailReq.action === "update" ? (
                <div>
                  <h3 className="text-xs uppercase tracking-wide text-gray-500 mb-2">
                    Proposed change
                  </h3>
                  <div className="rounded-md border bg-gray-50 dark:bg-muted/40">
                    <div className="grid grid-cols-[1fr_auto_1fr] text-xs">
                      <div className="px-3 py-2 font-medium border-b border-r">Field</div>
                      <div className="px-3 py-2 font-medium border-b">Current</div>
                      <div className="px-3 py-2 font-medium border-b border-l">Proposed</div>
                      {visibleFields(Object.keys(detailReq.proposed_changes)).map((k) => (
                        <DiffRow
                          key={k}
                          field={k}
                          current={
                            (detailReq.current_snapshot as Record<string, unknown> | null)?.[k]
                          }
                          proposed={detailReq.proposed_changes[k]}
                          labels={detailLabels}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ) : detailReq.action === "insert" ? (
                <div>
                  <h3 className="text-xs uppercase tracking-wide text-gray-500 mb-2">
                    New record to be created
                  </h3>
                  <div className="rounded-md border bg-gray-50 dark:bg-muted/40 text-xs">
                    {visibleFields(Object.keys(detailReq.proposed_changes)).map((k) => (
                      <div
                        key={k}
                        className="grid grid-cols-[1fr_1fr] border-b last:border-b-0"
                      >
                        <div className="px-3 py-2 border-r text-gray-500">
                          {fieldLabel(k)}
                        </div>
                        <div className="px-3 py-2">
                          {formatFieldValue(k, detailReq.proposed_changes[k], detailLabels)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-gray-500">
                    Approving will create this waiver after re-checking it against
                    the current dues.
                  </p>
                </div>
              ) : (
                <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-900 dark:text-red-200">
                  Approving this request will DELETE the payment row. The
                  receipt and audit trail are kept in the audit log.
                </div>
              )}

              {detailReq.status === "pending" && (
                <div>
                  <label className="text-xs uppercase tracking-wide text-gray-500 mb-1 block">
                    Review notes (optional)
                  </label>
                  <textarea
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    rows={2}
                    placeholder="Anything you want the requester to see…"
                    className="w-full rounded-md border border-gray-200 dark:border-border bg-white dark:bg-muted px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                </div>
              )}

              {detailReq.status !== "pending" && detailReq.review_notes && (
                <div>
                  <h3 className="text-xs uppercase tracking-wide text-gray-500 mb-1">
                    Review notes
                  </h3>
                  <p className="text-sm whitespace-pre-wrap">{detailReq.review_notes}</p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t flex-wrap">
                <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
                {detailReq.status === "pending" && (
                  <>
                    {(isAdmin || detailReq.requested_by === userId) && (
                      <Button
                        variant="outline"
                        onClick={() => doAction(detailReq.id, "cancel")}
                        disabled={submitting}
                      >
                        <RotateCcw className="h-4 w-4 mr-1" />
                        Cancel request
                      </Button>
                    )}
                    {isAdmin && !canReview && (
                      <span className="self-center text-xs text-amber-700 dark:text-amber-300">
                        Refunds are approved by a super admin.
                      </span>
                    )}
                    {canReview && (
                      <>
                        {verdictIsDuplicate(detailVerdict) ? (
                          // One click, with the reason written for the
                          // requester — a duplicate needs no deliberation.
                          <Button
                            variant="outline"
                            onClick={() =>
                              doAction(
                                detailReq.id,
                                "reject",
                                reviewNotes.trim() || duplicateRejectNote(detailVerdict)
                              )
                            }
                            disabled={submitting}
                            className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
                          >
                            <X className="h-4 w-4 mr-1" />
                            Reject as duplicate
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            onClick={() => doAction(detailReq.id, "reject")}
                            disabled={submitting}
                            className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
                          >
                            <X className="h-4 w-4 mr-1" />
                            Reject
                          </Button>
                        )}
                        <Button
                          onClick={() => doAction(detailReq.id, "approve")}
                          disabled={submitting || approveBlocked}
                          title={
                            approveBlocked
                              ? "This discount cannot be applied — see the note above"
                              : undefined
                          }
                          className="bg-green-600 hover:bg-green-700 text-white"
                        >
                          {submitting ? (
                            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4 mr-1" />
                          )}
                          Approve & apply
                        </Button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RequestsSkeleton({ compact, bulkBar }: { compact: boolean; bulkBar: boolean }) {
  const bar = "animate-pulse rounded bg-gray-200 dark:bg-muted";
  return (
    <div className="space-y-2">
      {bulkBar && <div className={cn(bar, "h-12 rounded-lg")} />}
      {compact ? (
        <div className="divide-y rounded-lg border bg-white dark:bg-card">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex h-14 items-center gap-4 px-3">
              <div className={cn(bar, "h-4 flex-[2]")} />
              <div className={cn(bar, "h-4 flex-1")} />
              <div className={cn(bar, "hidden h-4 flex-1 sm:block")} />
              <div className={cn(bar, "hidden h-4 w-24 sm:block")} />
            </div>
          ))}
        </div>
      ) : (
        Array.from({ length: 5 }, (_, i) => (
          <Card key={i}>
            <CardContent className="flex items-start justify-between gap-4 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className={cn(bar, "h-5 w-32")} />
                <div className={cn(bar, "h-4 w-1/2")} />
                <div className={cn(bar, "h-4 w-3/4")} />
              </div>
              <div className={cn(bar, "h-8 w-24")} />
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}

function DiffRow({
  field,
  current,
  proposed,
  labels,
}: {
  field: string;
  current: unknown;
  proposed: unknown;
  labels: EntityLabels;
}) {
  const changed = JSON.stringify(current) !== JSON.stringify(proposed);
  return (
    <>
      <div className="px-3 py-2 border-b border-r text-gray-700 dark:text-gray-300">
        {fieldLabel(field)}
      </div>
      <div className="px-3 py-2 border-b text-gray-700 dark:text-gray-300">
        {formatFieldValue(field, current, labels)}
      </div>
      <div
        className={`px-3 py-2 border-b border-l ${
          changed
            ? "bg-green-50 dark:bg-green-900/20 text-green-900 dark:text-green-200 font-medium"
            : "text-gray-700 dark:text-gray-300"
        }`}
      >
        {formatFieldValue(field, proposed, labels)}
      </div>
    </>
  );
}
