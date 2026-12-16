"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@nkps/shared/components/ui/card";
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
import { Button } from "@nkps/shared/components/ui/button";
import { Badge } from "@nkps/shared/components/ui/badge";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import {
  Loader2,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Users,
  CheckCircle2,
  CalendarCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  ActionDialog,
  type ActionRequest,
} from "@/components/exams/ActionDialog";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
} from "@/components/exams/ExamPageHeader";
import { YEAR_ROSTER_STATUSES } from "@/lib/class-roster";
import { useExamScope } from "@/components/exams/ExamScope";
import { formatClassName } from "@nkps/shared/lib/utils";
import { adminFetch, adminDelete } from "@nkps/shared/lib/admin-api";
import { Bone } from "@/components/exams/Bones";

interface PublishStatus {
  total: number;
  published: number;
  // Co-scholastic rows publish through the same action and the same scope, so
  // the stage-1 card reports them alongside the marks rather than hiding a
  // second workflow behind another button.
  non_scholastic_total: number;
  non_scholastic_published: number;
}

interface MarksheetVersion {
  id: string;
  version: number;
  published_at: string;
  unpublished_at: string | null;
  unpublish_reason: string | null;
}

interface StudentMarksheetRow {
  student_id: string;
  roll_number: number | null;
  full_name: string;
  admission_no: string;
  versions: MarksheetVersion[];
  active_version: MarksheetVersion | null;
}

// Lightweight count of active year_final publications for a class. The
// /finalize-year-final endpoint doesn't paginate per-student status today —
// we just track aggregate counts so the operator knows whether re-finalize
// will prompt for a reason and how many rows are live.
interface YearFinalStatus {
  enrolled: number;
  finalized_active: number;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function AdminPublishPage() {
  const {
    classId: selectedClassId,
    examTypeId: selectedExamTypeId,
    selectedClass,
    selectedExam,
  } = useExamScope();

  const [publishStatus, setPublishStatus] = useState<PublishStatus | null>(null);
  const [rows, setRows] = useState<StudentMarksheetRow[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [busy, setBusy] = useState(false);

  // Year-final mode (H16-A). Independent of the exam_type select — uses the
  // class's academic_year_id directly.
  const [yearFinalStatus, setYearFinalStatus] = useState<YearFinalStatus | null>(
    null
  );
  const [yearFinalBusy, setYearFinalBusy] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Whatever is being confirmed right now — every action here is seen by
  // parents or becomes an official document, so each one names the class and
  // exam it is about to touch.
  const [request, setRequest] = useState<ActionRequest | null>(null);
  const classLabel = selectedClass ? formatClassName(selectedClass) : "";
  const target = `${classLabel} · ${selectedExam?.name ?? ""}`;

  const latestLoad = useRef(0);
  // What the screen is on now. An action's refresh can fire after the class was
  // changed, and must not fill this class's table with the last one's students.
  const shownScope = useRef("");
  const fetchData = useCallback(async () => {
    if (shownScope.current !== `${selectedClassId}|${selectedExamTypeId}`) {
      return;
    }
    const load = ++latestLoad.current;
    if (!selectedClassId || !selectedExamTypeId) {
      setPublishStatus(null);
      setRows([]);
      setSelected(new Set());
      setLoadingData(false);
      return;
    }
    setLoadingData(true);
    try {
      const q = new URLSearchParams({
        class_id: selectedClassId,
        exam_type_id: selectedExamTypeId,
      }).toString();
      const [statusRes, listRes] = await Promise.all([
        adminFetch(`/api/results/publish?${q}`),
        adminFetch(`/api/results/finalize-marksheet?${q}`),
      ]);
      if (load !== latestLoad.current) return;
      if (statusRes.ok) {
        const data = await statusRes.json();
        if (load !== latestLoad.current) return;
        setPublishStatus(data as PublishStatus);
      } else {
        setPublishStatus(null);
      }
      if (listRes.ok) {
        const data = await listRes.json();
        if (load !== latestLoad.current) return;
        setRows((data.students ?? []) as StudentMarksheetRow[]);
      } else {
        setRows([]);
      }
      setSelected(new Set());
    } finally {
      if (load === latestLoad.current) setLoadingData(false);
    }
  }, [selectedClassId, selectedExamTypeId]);

  // A new class or exam starts from a blank slate: the last one's students
  // must not sit there with live Finalize buttons while the next ones load.
  // (A refresh after an action calls fetchData directly and keeps them.)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows([]);
    setPublishStatus(null);
    shownScope.current = `${selectedClassId}|${selectedExamTypeId}`;
    fetchData();
  }, [fetchData, selectedClassId, selectedExamTypeId]);

  async function togglePublishPost(next: boolean) {
    if (!selectedClassId || !selectedExamTypeId) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        toast.error("Not authenticated");
        return false;
      }
      const res = await fetch("/api/results/publish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          class_id: selectedClassId,
          exam_type_id: selectedExamTypeId,
          is_published: next,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to update publish state");
        return false;
      }
      toast.success(
        `${next ? "Published" : "Unpublished"} ${data.affected} result rows` +
          (data.non_scholastic_affected > 0
            ? ` · ${data.non_scholastic_affected} co-scholastic`
            : "")
      );
      fetchData();
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function finalize(
    studentIds?: string[],
    refinalizeReason?: string
  ) {
    if (!selectedClassId || !selectedExamTypeId) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        toast.error("Not authenticated");
        return false;
      }
      const res = await fetch("/api/results/finalize-marksheet", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          class_id: selectedClassId,
          exam_type_id: selectedExamTypeId,
          ...(studentIds && studentIds.length > 0 ? { student_ids: studentIds } : {}),
          ...(refinalizeReason ? { unpublish_reason_on_refinalize: refinalizeReason } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // The route returns 400 + prior_active_count when a reason is needed.
        // Ask for it and retry, so the admin gets a one-step flow.
        if (
          res.status === 400 &&
          typeof data?.prior_active_count === "number" &&
          data.prior_active_count > 0 &&
          !refinalizeReason
        ) {
          setRequest({
            title: "Finalize again?",
            description: `${data.prior_active_count} marksheet(s) for ${target} are already finalized. Finalizing again replaces them with a new version. The reason is kept with the old one.`,
            confirmLabel: "Finalize again",
            reasonPlaceholder: "e.g. Marks corrected for English",
            run: (reason) => finalize(studentIds, reason),
          });
          return;
        }
        toast.error(data.error ?? "Finalize failed");
        return false;
      }
      const msg = `Finalized ${data.finalized}` +
        (data.refinalized > 0 ? ` (${data.refinalized} re-finalized)` : "") +
        (data.skipped > 0 ? ` · ${data.skipped} skipped (no marks)` : "") +
        (data.errors?.length > 0 ? ` · ${data.errors.length} errors` : "");
      toast.success(msg);
      fetchData();
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function askPublish(next: boolean) {
    setRequest(
      next
        ? {
            title: `Publish results for ${target}?`,
            description:
              "Students and parents of this class will see these marks in their portal straight away. You can unpublish again at any time.",
            confirmLabel: "Publish",
            run: () => togglePublishPost(true),
          }
        : {
            title: `Hide results for ${target}?`,
            description:
              "Students and parents will stop seeing these marks until you publish again. Nothing is deleted.",
            confirmLabel: "Unpublish",
            destructive: true,
            run: () => togglePublishPost(false),
          }
    );
  }

  /** No ids means the whole class. */
  function askFinalize(studentIds?: string[]) {
    const scope = studentIds
      ? rows.filter((r) => studentIds.includes(r.student_id))
      : rows;
    const already = scope.filter((r) => r.active_version).length;
    // One student, first time: nothing to warn about.
    if (studentIds?.length === 1 && already === 0) {
      void finalize(studentIds);
      return;
    }
    setRequest({
      title: `Finalize ${scope.length} marksheet${scope.length === 1 ? "" : "s"} for ${target}?`,
      description:
        "This freezes the official marksheet. Marks edited later won't change it." +
        (already > 0
          ? ` ${already} already finalized will be replaced by a new version, so a reason is needed.`
          : ""),
      confirmLabel: "Finalize",
      ...(already > 0
        ? { reasonPlaceholder: "e.g. Marks corrected for English" }
        : {}),
      run: (reason) => finalize(studentIds, reason || undefined),
    });
  }

  function askUnpublishMarksheets(studentIds: string[]) {
    setRequest({
      title: `Unpublish ${studentIds.length} marksheet${studentIds.length === 1 ? "" : "s"}?`,
      description: `The finalized marksheet for ${target} is withdrawn, and downloads go back to showing live marks. The reason is kept on record.`,
      confirmLabel: "Unpublish",
      destructive: true,
      reasonPlaceholder: "e.g. Correction needed for Maths marks",
      run: (reason) => unpublishMarksheets(studentIds, reason),
    });
  }

  async function unpublishMarksheets(studentIds: string[], reason: string) {
    if (!selectedClassId || !selectedExamTypeId) return;
    setBusy(true);
    try {
      const res = await adminDelete("/api/results/finalize-marksheet", {
        class_id: selectedClassId,
        exam_type_id: selectedExamTypeId,
        unpublish_reason: reason,
        student_ids: studentIds,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Unpublish failed");
        return false;
      }
      toast.success(`Unpublished ${data.affected} marksheets`);
      fetchData();
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Resolve the class's academic_year_id from the loaded list. We rely on
  // it for the year-final flow; the per-exam flow uses exam_type_id only.
  const selectedClassYearId = selectedClass?.academic_year_id ?? "";

  // Refresh year-final status whenever the class changes. Counts active
  // enrollments + the live `marksheet_publications` rows of kind='year_final'
  // for that (class, year). No dedicated list endpoint today — direct query
  // is fine for an aggregate.
  const latestYearFinalLoad = useRef(0);
  const shownClass = useRef("");
  const fetchYearFinalStatus = useCallback(async () => {
    if (shownClass.current !== selectedClassId) return;
    const load = ++latestYearFinalLoad.current;
    if (!selectedClassId || !selectedClassYearId) {
      setYearFinalStatus(null);
      return;
    }
    const supabase = createClient();
    const [{ count: enrolled }, { count: finalizedActive }] = await Promise.all([
      supabase
        .from("student_enrollments")
        .select("id", { count: "exact", head: true })
        .eq("class_id", selectedClassId)
        .eq("academic_year_id", selectedClassYearId)
        .in("status", YEAR_ROSTER_STATUSES),
      supabase
        .from("marksheet_publications")
        .select("id", { count: "exact", head: true })
        .eq("class_id", selectedClassId)
        .eq("academic_year_id", selectedClassYearId)
        .eq("kind", "year_final")
        .is("unpublished_at", null),
    ]);
    if (load !== latestYearFinalLoad.current) return;
    setYearFinalStatus({
      enrolled: enrolled ?? 0,
      finalized_active: finalizedActive ?? 0,
    });
  }, [selectedClassId, selectedClassYearId]);

  useEffect(() => {
    shownClass.current = selectedClassId;
    fetchYearFinalStatus();
  }, [fetchYearFinalStatus, selectedClassId]);

  async function finalizeYearFinal(reason?: string) {
    if (!selectedClassId || !selectedClassYearId) return;
    setYearFinalBusy(true);
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        toast.error("Not authenticated");
        return false;
      }
      const res = await fetch("/api/results/finalize-year-final", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          class_id: selectedClassId,
          academic_year_id: selectedClassYearId,
          ...(reason ? { unpublish_reason_on_refinalize: reason } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (
          res.status === 400 &&
          typeof data?.prior_active_count === "number" &&
          data.prior_active_count > 0 &&
          !reason
        ) {
          setRequest({
            title: "Finalize the year again?",
            description: `${data.prior_active_count} year-final marksheet(s) for ${classLabel} are already finalized. Finalizing again replaces them with a new version.`,
            confirmLabel: "Finalize again",
            reasonPlaceholder: "e.g. Marks corrected after re-checking",
            run: (again) => finalizeYearFinal(again),
          });
          return;
        }
        toast.error(data.error ?? "Year-final finalize failed");
        return false;
      }
      const msg =
        `Year-final: ${data.finalized}` +
        (data.refinalized > 0 ? ` (${data.refinalized} re-finalized)` : "") +
        (data.skipped > 0 ? ` · ${data.skipped} skipped (no marks)` : "") +
        (data.errors?.length > 0 ? ` · ${data.errors.length} errors` : "");
      toast.success(msg);
      fetchYearFinalStatus();
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setYearFinalBusy(false);
    }
  }

  function askFinalizeYear() {
    const already = yearFinalStatus?.finalized_active ?? 0;
    setRequest({
      title: `Finalize the year for ${classLabel}?`,
      description:
        "This freezes the end-of-year marksheet (rank, division, final percentage) for the whole class. Do it once promotion is decided." +
        (already > 0
          ? ` ${already} already finalized will be replaced by a new version, so a reason is needed.`
          : ""),
      confirmLabel: "Finalize year",
      ...(already > 0
        ? { reasonPlaceholder: "e.g. Marks corrected after re-checking" }
        : {}),
      run: (reason) => finalizeYearFinal(reason || undefined),
    });
  }

  function askUnpublishYear() {
    setRequest({
      title: `Unpublish the year-final marksheets for ${classLabel}?`,
      description:
        "Every year-final marksheet of this class is withdrawn, and downloads go back to showing live marks. The reason is kept on record.",
      confirmLabel: "Unpublish all",
      destructive: true,
      reasonPlaceholder: "e.g. Promotion decisions changed for 3 students",
      run: (reason) => unpublishYearFinal(reason),
    });
  }

  async function unpublishYearFinal(reason: string) {
    if (!selectedClassId || !selectedClassYearId) return;
    setYearFinalBusy(true);
    try {
      const res = await adminDelete("/api/results/finalize-year-final", {
        class_id: selectedClassId,
        academic_year_id: selectedClassYearId,
        unpublish_reason: reason,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Year-final unpublish failed");
        return false;
      }
      toast.success(`Unpublished ${data.affected} year-final marksheet(s)`);
      fetchYearFinalStatus();
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setYearFinalBusy(false);
    }
  }

  // Header sort/filter accessors — mirror what the matching cell renders.
  const columns = useMemo<TableColumns<StudentMarksheetRow>>(
    () => ({
      roll: { label: "Roll", value: (r) => r.roll_number, filter: "none" },
      student: { label: "Student", value: (r) => r.full_name, filter: "text" },
      admission: {
        label: "Admission",
        value: (r) => r.admission_no || null,
        filter: "text",
      },
      status: {
        label: "Marksheet status",
        value: (r) =>
          r.active_version
            ? "Published"
            : r.versions.length > 0
              ? "Unpublished"
              : "Not finalized",
      },
    }),
    []
  );

  const table = useTableControls({ rows, columns });
  // Select-all covers what the header filters leave on screen.
  const visibleRows = table.rows;

  const allSelected =
    visibleRows.length > 0 && selected.size === visibleRows.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(visibleRows.map((r) => r.student_id)));
  };
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const summary = useMemo(() => {
    const finalized = rows.filter((r) => r.active_version).length;
    const pending = rows.length - finalized;
    return { total: rows.length, finalized, pending };
  }, [rows]);

  // Stage 1 acts on marks and co-scholastic grades together, so its empty
  // state and button enablement key off the combined counts — a class with
  // co-scholastic grades but no marks rows must still be publishable.
  const stage1 = useMemo(() => {
    if (!publishStatus) return null;
    return {
      total: publishStatus.total + publishStatus.non_scholastic_total,
      published:
        publishStatus.published + publishStatus.non_scholastic_published,
    };
  }, [publishStatus]);

  const activeSelectedIds = useMemo(
    () =>
      rows
        .filter((r) => selected.has(r.student_id) && r.active_version)
        .map((r) => r.student_id),
    [rows, selected]
  );

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Publish & Finalize"
        description="First let parents see the marks online. When nothing more will change, freeze the official marksheets."
      />
      <ExamScopeBar />

      {!(selectedClassId && selectedExamTypeId) && (
        <PickFirst>
          Pick a class and an exam to publish its results. The year-final
          marksheet needs only a class.
        </PickFirst>
      )}

      {selectedClassId && selectedExamTypeId && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* ── Stage 1: Online publish ───────────────────────────────── */}
          <Card className="bg-white dark:bg-card rounded-2xl">
            <CardHeader>
              <CardTitle className="text-navy-900 dark:text-white flex items-center gap-2">
                <Eye className="h-4 w-4" />
                1 · Show to parents online
              </CardTitle>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Marks and co-scholastic grades appear in the student and parent
                portals. Marks can still be corrected afterwards.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <SkeletonHandoff
                loading={loadingData || !publishStatus || !stage1}
                skeleton={<StageBones tiles={1} />}
              >
                {() =>
                  !publishStatus || !stage1 ? null : stage1.total === 0 ? (
                    <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">
                      No results recorded for this class + exam yet.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg border border-gray-200 dark:border-border p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-gray-500 dark:text-gray-400">
                            Result rows
                          </span>
                          <span className="font-medium text-navy-900 dark:text-white">
                            {publishStatus.total}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-gray-500 dark:text-gray-400">
                            Co-scholastic rows
                          </span>
                          <span className="font-medium text-navy-900 dark:text-white">
                            {publishStatus.non_scholastic_total}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-gray-500 dark:text-gray-400">
                            Published
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              stage1.published === stage1.total &&
                              stage1.published > 0
                                ? "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800"
                                : "text-gray-500 dark:text-gray-400"
                            }
                          >
                            {stage1.published} / {stage1.total}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          onClick={() => askPublish(true)}
                          disabled={busy || stage1.published === stage1.total}
                          className="flex-1 bg-navy-900 text-white hover:bg-navy-900/90"
                          size="sm"
                        >
                          <Eye className="h-4 w-4 mr-2" />
                          Publish all
                        </Button>
                        <Button
                          onClick={() => askPublish(false)}
                          disabled={busy || stage1.published === 0}
                          variant="outline"
                          className="flex-1"
                          size="sm"
                        >
                          <EyeOff className="h-4 w-4 mr-2" />
                          Unpublish all
                        </Button>
                      </div>
                    </div>
                  )
                }
              </SkeletonHandoff>
            </CardContent>
          </Card>

          {/* ── Stage 2: Finalize marksheet ──────────────────────────── */}
          <Card className="bg-white dark:bg-card rounded-2xl">
            <CardHeader>
              <CardTitle className="text-navy-900 dark:text-white flex items-center gap-2">
                <Lock className="h-4 w-4" />
                2 · Freeze the official marksheets
              </CardTitle>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Saves each student&apos;s marksheet as it stands now. Later mark
                edits don&apos;t change it; finalizing again makes a new version.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <SkeletonHandoff
                loading={loadingData}
                skeleton={<StageBones tiles={3} />}
              >
                {() =>
                  rows.length === 0 ? (
                    <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">
                      No active enrollments for this class.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2 text-xs"> {/* mobile-layout-ok: counter tiles, a label and a number */}
                        <div className="rounded-lg border border-gray-200 dark:border-border p-2 text-center">
                          <div className="text-gray-500 dark:text-gray-400">Students</div>
                          <div className="font-semibold text-navy-900 dark:text-white">
                            {summary.total}
                          </div>
                        </div>
                        <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/20 p-2 text-center">
                          <div className="text-gray-500 dark:text-gray-400">Finalized</div>
                          <div className="font-semibold text-green-700 dark:text-green-400">
                            {summary.finalized}
                          </div>
                        </div>
                        <div className="rounded-lg border border-gray-200 dark:border-border p-2 text-center">
                          <div className="text-gray-500 dark:text-gray-400">Pending</div>
                          <div className="font-semibold text-navy-900 dark:text-white">
                            {summary.pending}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        <Button
                          onClick={() => askFinalize()}
                          disabled={busy}
                          className="bg-navy-900 text-white hover:bg-navy-900/90"
                          size="sm"
                        >
                          <Lock className="h-4 w-4 mr-2" />
                          Finalize all
                        </Button>
                        {selected.size > 0 && (
                          <Button
                            onClick={() => askFinalize(Array.from(selected))}
                            disabled={busy}
                            variant="outline"
                            size="sm"
                          >
                            <Users className="h-4 w-4 mr-2" />
                            Finalize selected ({selected.size})
                          </Button>
                        )}
                        {activeSelectedIds.length > 0 && (
                          <Button
                            onClick={() => askUnpublishMarksheets(activeSelectedIds)}
                            disabled={busy}
                            variant="outline"
                            size="sm"
                          >
                            <LockOpen className="h-4 w-4 mr-2" />
                            Unpublish selected ({activeSelectedIds.length})
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                }
              </SkeletonHandoff>
            </CardContent>
          </Card>
        </div>
      )}

      {selectedClassId && selectedExamTypeId && rows.length > 0 && (
        <Card className="bg-white dark:bg-card rounded-2xl">
          <CardHeader>
            <CardTitle className="text-navy-900 dark:text-white">
              Students
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
              <TableFilterSummary
                ctl={table}
                total={rows.length}
                shown={visibleRows.length}
                className="mb-0 mr-auto"
            />
              <TableExportButton
                ctl={table}
                filename="result-publishing"
                title="Result Publishing"
                featureKey="publish_results"
              />
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="h-4 w-4"
                      />
                    </TableHead>
                    <SortFilterHead ctl={table} col="roll" className="w-16" />
                    <SortFilterHead ctl={table} col="student" />
                    <SortFilterHead ctl={table} col="admission" className="w-28" />
                    <SortFilterHead ctl={table} col="status" />
                    <TableHead className="w-[220px] text-right">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-10 text-center text-gray-500 dark:text-gray-400">
                        No students match the column filters.
                      </TableCell>
                    </TableRow>
                  )}
                  {visibleRows.map((r) => {
                    const active = r.active_version;
                    return (
                      <TableRow key={r.student_id}>
                        <TableCell>
                          <input
                            type="checkbox"
                            checked={selected.has(r.student_id)}
                            onChange={() => toggleSelect(r.student_id)}
                            className="h-4 w-4"
                          />
                        </TableCell>
                        <TableCell className="font-medium">
                          {r.roll_number ?? "-"}
                        </TableCell>
                        <TableCell>{r.full_name}</TableCell>
                        <TableCell className="text-sm text-gray-500 dark:text-gray-400">
                          {r.admission_no || "—"}
                        </TableCell>
                        <TableCell>
                          {active ? (
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className="bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800"
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />v
                                {active.version} · {formatWhen(active.published_at)}
                              </Badge>
                              {r.versions.length > 1 && (
                                <span className="text-[10px] text-gray-400">
                                  {r.versions.length} versions
                                </span>
                              )}
                            </div>
                          ) : r.versions.length > 0 ? (
                            <Badge
                              variant="outline"
                              className="text-gray-500 dark:text-gray-400"
                            >
                              Unpublished
                              {r.versions[0].unpublish_reason && (
                                <span className="ml-1 truncate max-w-[180px] inline-block align-bottom">
                                  · {r.versions[0].unpublish_reason}
                                </span>
                              )}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-gray-400 dark:text-gray-500"
                            >
                              Not finalized
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => askFinalize([r.student_id])}
                              disabled={busy}
                            >
                              {active ? "Re-finalize" : "Finalize"}
                            </Button>
                            {active && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  askUnpublishMarksheets([r.student_id])
                                }
                                disabled={busy}
                              >
                                <LockOpen className="h-4 w-4 mr-1" />
                                Unpublish
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Year-final marksheet (H16-A) ────────────────────────────
          Independent of the exam-type selector — uses the class's
          academic_year_id. Snapshot version V2 captures the year-end
          aggregate so subsequent mark edits don't mutate the published
          year-final report cards. */}
      {selectedClassId && (
        <Card className="bg-white dark:bg-card rounded-2xl">
          <CardHeader>
            <CardTitle className="text-navy-900 dark:text-white flex items-center gap-2">
              <CalendarCheck className="h-4 w-4" />
              Year-Final Marksheet
            </CardTitle>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Once a year, after promotion is decided: freezes rank, division
              and final percentage for the whole class.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <SkeletonHandoff
              loading={yearFinalStatus === null}
              skeleton={<StageBones tiles={2} />}
            >
              {() =>
                yearFinalStatus && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 text-xs"> {/* mobile-layout-ok: counter tiles, a label and a number */}
                      <div className="rounded-lg border border-gray-200 dark:border-border p-2 text-center">
                        <div className="text-gray-500 dark:text-gray-400">
                          Active enrollments
                        </div>
                        <div className="font-semibold text-navy-900 dark:text-white">
                          {yearFinalStatus.enrolled}
                        </div>
                      </div>
                      <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/20 p-2 text-center">
                        <div className="text-gray-500 dark:text-gray-400">
                          Year-final finalized
                        </div>
                        <div className="font-semibold text-green-700 dark:text-green-400">
                          {yearFinalStatus.finalized_active}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        onClick={askFinalizeYear}
                        disabled={
                          yearFinalBusy || yearFinalStatus.enrolled === 0
                        }
                        className="bg-navy-900 text-white hover:bg-navy-900/90"
                        size="sm"
                      >
                        {yearFinalBusy && (
                          <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        )}
                        <Lock className="h-4 w-4 mr-2" />
                        {yearFinalStatus.finalized_active > 0
                          ? "Re-finalize all"
                          : "Finalize all"}
                      </Button>
                      {yearFinalStatus.finalized_active > 0 && (
                        <Button
                          onClick={askUnpublishYear}
                          disabled={yearFinalBusy}
                          variant="outline"
                          size="sm"
                        >
                          <LockOpen className="h-4 w-4 mr-2" />
                          Unpublish all year-final
                        </Button>
                      )}
                    </div>
                    {yearFinalStatus.enrolled === 0 && (
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        No active enrollments to finalize.
                      </p>
                    )}
                  </div>
                )
              }
            </SkeletonHandoff>
          </CardContent>
        </Card>
      )}

      <ActionDialog request={request} onChange={setRequest} />
    </div>
  );
}

/** Counters over a row of buttons: what each publishing card holds. */
function StageBones({ tiles }: { tiles: number }) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {Array.from({ length: tiles }, (_, i) => (
          <Bone
            key={i}
            className={tiles === 1 ? "h-24 flex-1 rounded-lg" : "h-13 flex-1 rounded-lg"}
          />
        ))}
      </div>
      <Bone className="h-9 w-40 rounded-lg sm:h-7" />
    </div>
  );
}
