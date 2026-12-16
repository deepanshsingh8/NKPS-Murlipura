"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@nkps/shared/components/ui/card";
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
import { Input } from "@nkps/shared/components/ui/input";
import { Button } from "@nkps/shared/components/ui/button";
import { Badge } from "@nkps/shared/components/ui/badge";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { toast } from "sonner";
import {
  Loader2,
  Save,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
  ScopeField,
} from "@/components/exams/ExamPageHeader";
import { useExamScope, useUnsavedChanges } from "@/components/exams/ExamScope";
import type { SupplementaryEligibleResult } from "@/lib/supplementary";
import { Bone, TableBones } from "@/components/exams/Bones";

interface RowState {
  retest_marks: string;
  retest_max: string;
  passed: boolean;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AdminSupplementaryPage() {
  const { classId, examTypeId } = useExamScope();
  const [retestDate, setRetestDate] = useState(todayISO());

  const [data, setData] = useState<SupplementaryEligibleResult | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>({});

  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  useUnsavedChanges(unsaved);

  const shownScope = useRef("");
  useEffect(() => {
    shownScope.current = `${classId}|${examTypeId}`;
    setUnsaved(false);
    if (!classId || !examTypeId) {
      setData(null);
      setRows({});
      return;
    }
    let cancelled = false;
    async function load() {
      setLoadingData(true);
      try {
        const res = await fetch(
          `/api/supplementary/eligible?class_id=${encodeURIComponent(
            classId
          )}&exam_type_id=${encodeURIComponent(examTypeId)}`
        );
        if (cancelled) return;
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          toast.error(body.error ?? "Failed to load eligibility list");
          setData(null);
          return;
        }
        const body = (await res.json()) as SupplementaryEligibleResult;
        if (cancelled) return;
        setData(body);
        setUnsaved(false);
        // Seed row state from existing attempts (or sensible defaults).
        const map: Record<string, RowState> = {};
        for (const e of body.entries) {
          const key = `${e.student_id}|${e.subject_id}`;
          map[key] = {
            retest_marks: e.attempt_marks !== null ? String(e.attempt_marks) : "",
            retest_max: String(e.attempt_max_marks ?? e.max_marks),
            passed: e.attempt_passed ?? false,
          };
        }
        setRows(map);
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [classId, examTypeId]);

  const passThresholdMarks = useMemo(
    () =>
      new Map(
        (data?.entries ?? []).map((e) => [
          `${e.student_id}|${e.subject_id}`,
          e.pass_threshold_marks,
        ])
      ),
    [data]
  );

  function patch(key: string, patchObj: Partial<RowState>) {
    setRows((prev) => ({
      ...prev,
      [key]: {
        retest_marks: prev[key]?.retest_marks ?? "",
        retest_max: prev[key]?.retest_max ?? "",
        passed: prev[key]?.passed ?? false,
        ...patchObj,
      },
    }));
  }

  function autoComputePassed(key: string) {
    const r = rows[key];
    if (!r) return;
    const obtained = Number(r.retest_marks);
    const max = Number(r.retest_max);
    const threshold = passThresholdMarks.get(key) ?? 0;
    if (Number.isNaN(obtained) || Number.isNaN(max) || max <= 0) return;
    // Threshold from eligibility lib is in original-exam marks; if retest
    // uses a different max, scale the threshold proportionally.
    const original = data?.entries.find(
      (e) => `${e.student_id}|${e.subject_id}` === key
    );
    const scaledThreshold =
      original && original.max_marks > 0
        ? (threshold / original.max_marks) * max
        : threshold;
    patch(key, { passed: obtained >= scaledThreshold });
  }

  async function handleSave() {
    if (!data || !classId || !examTypeId) return;
    const entries = data.entries
      .map((e) => {
        const key = `${e.student_id}|${e.subject_id}`;
        const r = rows[key];
        if (!r) return null;
        const marks = Number(r.retest_marks);
        const max = Number(r.retest_max);
        if (
          r.retest_marks === "" ||
          Number.isNaN(marks) ||
          Number.isNaN(max) ||
          max <= 0
        ) {
          return null;
        }
        return {
          student_id: e.student_id,
          subject_id: e.subject_id,
          marks_obtained: marks,
          max_marks: max,
          passed: r.passed,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (entries.length === 0) {
      toast.error("No retest marks to save");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/supplementary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          class_id: classId,
          parent_exam_type_id: examTypeId,
          retest_date: retestDate || null,
          entries,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error(body.error ?? "Save failed");
        return;
      }
      toast.success(`Saved ${body.count} retest entries`);
      // The class was changed while this was saving: that list is not ours.
      const stillHere = () =>
        shownScope.current === `${classId}|${examTypeId}`;
      if (!stillHere()) return;
      setUnsaved(false);
      // Reload
      const reload = await fetch(
        `/api/supplementary/eligible?class_id=${encodeURIComponent(
          classId
        )}&exam_type_id=${encodeURIComponent(examTypeId)}`
      );
      if (reload.ok) {
        const fresh = await reload.json();
        if (stillHere()) setData(fresh);
      }
    } finally {
      setSaving(false);
    }
  }

  const canAct = Boolean(classId && examTypeId);

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Supplementary Exams"
        description="Students who narrowly failed and qualify for a retest. Enter the retest marks and the final result updates itself."
      />
      <ExamScopeBar>
        <ScopeField label="Retest date">
          <Input
            type="date"
            value={retestDate}
            onChange={(e) => setRetestDate(e.target.value)}
          />
        </ScopeField>
      </ExamScopeBar>

      {!canAct && (
        <PickFirst>
          Pick a class and the exam that was failed to see who qualifies.
        </PickFirst>
      )}

      {data && data.meta.has_result_master === false ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              No Result Master configured for this class — eligibility falls
              back to the global pass mark default ({data.meta.pass_mark_value}
              {data.meta.pass_mark_mode === "percentage" ? "%" : " marks"}).
            </p>
          </CardContent>
        </Card>
      ) : null}

      {data && data.meta.min_for_supplementary === null ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              No minimum mark for a retest is set on Result Master, so every
              failing student is shown as eligible. Set a
              threshold (e.g. 25
              {data.meta.pass_mark_mode === "percentage" ? "%" : " marks"}) on
              the Result Master page to restrict eligibility.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <SkeletonHandoff
        loading={canAct && loadingData}
        skeleton={
          <Card>
            <CardHeader>
              <Bone className="h-5 w-56" />
            </CardHeader>
            <CardContent>
              <TableBones rows={8} columns={6} />
            </CardContent>
          </Card>
        }
      >
        {() =>
          data ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Eligibility — {data.entries.length} candidate
                  {data.entries.length === 1 ? "" : "s"}
                </CardTitle>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Cap per student: {data.meta.max_supplementary_subjects} subject
                  {data.meta.max_supplementary_subjects === 1 ? "" : "s"} ·
                  Pass action:{" "}
                  <code>{data.meta.supplementary_pass_action}</code>
                </p>
              </CardHeader>
              <CardContent>
                {data.entries.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400 py-4">
                    No students currently eligible for supplementary in this
                    exam.
                  </p>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-14">Roll</TableHead>
                            <TableHead className="min-w-[180px]">Student</TableHead>
                            <TableHead>Subject</TableHead>
                            <TableHead className="w-28 text-right">
                              Original
                            </TableHead>
                            <TableHead className="w-28 text-right">
                              Pass cutoff
                            </TableHead>
                            <TableHead className="w-32">Retest marks</TableHead>
                            <TableHead className="min-w-28">Out of</TableHead>
                            <TableHead className="w-32">Outcome</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.entries.map((e) => {
                            const key = `${e.student_id}|${e.subject_id}`;
                            const r = rows[key] ?? {
                              retest_marks: "",
                              retest_max: String(e.max_marks),
                              passed: false,
                            };
                            return (
                              <TableRow key={key}>
                                <TableCell className="font-medium">
                                  {e.roll_number ?? "—"}
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-col">
                                    <span>{e.full_name}</span>
                                    <span className="text-[11px] text-gray-500 dark:text-gray-400">
                                      {e.admission_no}
                                    </span>
                                  </div>
                                </TableCell>
                                <TableCell>{e.subject_name}</TableCell>
                                <TableCell className="text-right">
                                  <span
                                    className={
                                      e.marks_obtained < e.pass_threshold_marks
                                        ? "text-red-600 dark:text-red-400 font-medium"
                                        : ""
                                    }
                                  >
                                    {e.marks_obtained}/{e.max_marks}
                                  </span>
                                </TableCell>
                                <TableCell className="text-right">
                                  {e.pass_threshold_marks.toFixed(1)}
                                </TableCell>
                                <TableCell>
                                  <Input
                                    type="number"
                                    min={0}
                                    max={Number(r.retest_max) || e.max_marks}
                                    step="0.5"
                                    className="h-8 text-xs"
                                    value={r.retest_marks}
                                    onChange={(ev) => {
                                      setUnsaved(true);
                                      patch(key, {
                                        retest_marks: ev.target.value,
                                      });
                                    }}
                                    onBlur={() => autoComputePassed(key)}
                                  />
                                </TableCell>
                                <TableCell>
                                  <Input
                                    type="number"
                                    min={0}
                                    step="0.5"
                                    className="h-8 text-xs"
                                    value={r.retest_max}
                                    onChange={(ev) => {
                                      setUnsaved(true);
                                      patch(key, { retest_max: ev.target.value });
                                    }}
                                    onBlur={() => autoComputePassed(key)}
                                  />
                                </TableCell>
                                <TableCell>
                                  <Select
                                    value={r.passed ? "passed" : "failed"}
                                    onValueChange={(v) => {
                                      setUnsaved(true);
                                      patch(key, { passed: v === "passed" });
                                    }}
                                  >
                                    <SelectTrigger className="h-8 text-xs">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="passed">
                                        <span className="flex items-center gap-1">
                                          <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-400" />
                                          Passed
                                        </span>
                                      </SelectItem>
                                      <SelectItem value="failed">
                                        <span className="flex items-center gap-1">
                                          <XCircle className="h-3 w-3 text-red-600 dark:text-red-400" />
                                          Failed
                                        </span>
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                  {e.has_attempt ? (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] mt-1"
                                    >
                                      saved
                                    </Badge>
                                  ) : null}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="flex items-center justify-end mt-4">
                      <Button onClick={handleSave} disabled={saving}>
                        {saving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {saving ? "Saving…" : "Save retest marks"}
                      </Button>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-2 text-right">
                      Passed entries are substituted into final-result computation
                      using the configured action ({data.meta.supplementary_pass_action}).
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          ) : null
        }
      </SkeletonHandoff>
    </div>
  );
}
