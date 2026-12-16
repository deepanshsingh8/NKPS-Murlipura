"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { adminFetch } from "@nkps/shared/lib/admin-api";
import { Button } from "@nkps/shared/components/ui/button";
import { Checkbox } from "@nkps/shared/components/ui/checkbox";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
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
import { ProgressButton } from "@nkps/shared/components/ui/progress-button";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import {
  Download,
  Loader2,
  Users,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { saveResponse } from "@nkps/shared/lib/table-export";
import {
  ExamScopeBar,
  PickFirst,
  ScopeField,
} from "@/components/exams/ExamPageHeader";
import { useExamScope } from "@/components/exams/ExamScope";
import { Bone, TableBones } from "@/components/exams/Bones";

interface TemplateOption {
  id: string;
  name: string;
  is_default: boolean;
  is_active: boolean;
}

interface StudentRow {
  student_id: string;
  full_name: string;
  father_name: string | null;
  admission_no: string;
  phone: string | null;
  roll_number: number | null;
}

interface ScheduleCheck {
  exists: boolean;
  count: number;
}

export function AdmitCardGenerateTab({
  templates,
}: {
  templates: TemplateOption[];
}) {
  const {
    classId: selectedClassId,
    examTypeId: selectedExamTypeId,
    hrefWithScope,
  } = useExamScope();
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scheduleCheck, setScheduleCheck] = useState<ScheduleCheck | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [downloading, setDownloading] = useState<"selected" | "all" | null>(
    null
  );
  // The row being downloaded, so a double-click can't fire two renders.
  const [downloadingOne, setDownloadingOne] = useState<string | null>(null);

  const activeTemplates = useMemo(
    () => templates.filter((t) => t.is_active),
    [templates]
  );

  // Pre-select the default template if one exists.
  useEffect(() => {
    if (!selectedTemplateId && activeTemplates.length > 0) {
      const def = activeTemplates.find((t) => t.is_default);
      setSelectedTemplateId(def?.id ?? activeTemplates[0].id);
    }
  }, [activeTemplates, selectedTemplateId]);

  // Students appear as soon as a class and exam are picked. The counter drops
  // a slower answer for a class that has since been left, so a download can
  // never pair one class's students with another's exam.
  const latestLoad = useRef(0);
  const loadStudents = useCallback(async () => {
    const load = ++latestLoad.current;
    setStudents([]);
    setSelectedIds(new Set());
    setScheduleCheck(null);
    if (!selectedClassId || !selectedExamTypeId) {
      setLoadingStudents(false);
      return;
    }
    setLoadingStudents(true);
    try {
      const supabase = createClient();

      // Students first.
      const { data: enrollments, error } = await supabase
        .from("student_enrollments")
        .select(
          "student_id, roll_number, students(id, full_name, father_name, admission_no, phone)"
        )
        .eq("class_id", selectedClassId)
        .eq("status", "active")
        .order("roll_number", { ascending: true, nullsFirst: false });

      if (load !== latestLoad.current) return;
      if (error) {
        toast.error("Failed to load students");
        setStudents([]);
      } else {
        const rows: StudentRow[] = (enrollments ?? []).map((e) => {
          const s = e.students as unknown as {
            id: string;
            full_name: string;
            father_name: string | null;
            admission_no: string;
            phone: string | null;
          };
          return {
            student_id: s.id,
            full_name: s.full_name,
            father_name: s.father_name,
            admission_no: s.admission_no,
            phone: s.phone,
            roll_number: e.roll_number ?? null,
          };
        });
        setStudents(rows);
      }

      // Schedule sanity check so admin knows if the admit card will have
      // an empty schedule table.
      const { count } = await supabase
        .from("exam_schedules")
        .select("id", { count: "exact", head: true })
        .eq("class_id", selectedClassId)
        .eq("exam_type_id", selectedExamTypeId);
      if (load !== latestLoad.current) return;
      setScheduleCheck({ exists: (count ?? 0) > 0, count: count ?? 0 });
    } finally {
      if (load === latestLoad.current) setLoadingStudents(false);
    }
  }, [selectedClassId, selectedExamTypeId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStudents();
  }, [loadStudents]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds((prev) =>
      prev.size === students.length
        ? new Set()
        : new Set(students.map((s) => s.student_id))
    );
  };

  const downloadBulk = async (mode: "selected" | "all") => {
    if (!selectedExamTypeId || !selectedClassId) {
      toast.error("Pick exam, class, and template first.");
      return;
    }
    if (!selectedTemplateId) {
      toast.error("Pick a template (or set a default).");
      return;
    }
    if (mode === "selected" && selectedIds.size === 0) {
      toast.error("Select at least one student.");
      return;
    }
    setDownloading(mode);
    try {
      const params = new URLSearchParams();
      params.set("class_id", selectedClassId);
      params.set("exam_type_id", selectedExamTypeId);
      params.set("template_id", selectedTemplateId);
      if (mode === "selected") {
        // Send as a comma-joined string (the API accepts both forms).
        params.set("student_ids", Array.from(selectedIds).join(","));
      }
      const res = await adminFetch(
        `/api/admit-cards/bulk?${params.toString()}`
      );
      const failure = await saveResponse(
        res,
        "admit-cards.pdf",
        `Failed to generate admit cards (${res.status})`
      );
      if (failure) toast.error(failure);
      else toast.success("Admit cards downloaded");
    } catch {
      toast.error("Couldn't download the admit cards. Check your connection and try again.");
    } finally {
      setDownloading(null);
    }
  };

  const downloadOne = async (student: StudentRow) => {
    if (!selectedExamTypeId) {
      toast.error("Pick an exam first.");
      return;
    }
    if (!selectedTemplateId) {
      toast.error("Pick a template first.");
      return;
    }
    const params = new URLSearchParams({
      student_id: student.student_id,
      exam_type_id: selectedExamTypeId,
      template_id: selectedTemplateId,
    });
    setDownloadingOne(student.student_id);
    try {
      const res = await adminFetch(
        `/api/admit-cards/pdf?${params.toString()}`
      );
      const failure = await saveResponse(
        res,
        `admit-card-${student.full_name.replace(/\W+/g, "_")}.pdf`,
        "Couldn't generate the admit card"
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error("Couldn't download the admit card. Check your connection and try again.");
    } finally {
      setDownloadingOne(null);
    }
  };

  const allSelected =
    students.length > 0 && selectedIds.size === students.length;

  return (
    <div className="space-y-4">
      <ExamScopeBar>
        <ScopeField label="Template">
          <Select
            value={selectedTemplateId}
            items={activeTemplates.map((t) => ({
              value: t.id,
              label: t.is_default ? `${t.name} (default)` : t.name,
            }))}
            onValueChange={(v) => v && setSelectedTemplateId(v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select template" />
            </SelectTrigger>
            <SelectContent>
              {activeTemplates.map((t) => (
                <SelectItem key={t.id} value={t.id} label={t.name}>
                  {t.name} {t.is_default ? "· Default" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ScopeField>
      </ExamScopeBar>

      {scheduleCheck && !scheduleCheck.exists && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/20 p-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            No papers are scheduled for this class and exam yet. Cards will
            still print, but with an empty timetable.
            Fill in the{" "}
            <Link
              href={hrefWithScope("/exams/timetable")}
              className="underline font-medium"
            >
              Exam Timetable
            </Link>{" "}
            first for a complete card.
          </div>
        </div>
      )}

      {!(selectedClassId && selectedExamTypeId) ? (
        <PickFirst>Pick a class and an exam to list its students.</PickFirst>
      ) : (
        <SkeletonHandoff
          loading={loadingStudents && students.length === 0}
          skeleton={
            <Card className="bg-white dark:bg-card rounded-2xl">
              <CardContent className="space-y-3 pt-6">
                <Bone className="ml-auto h-9 w-64 max-w-full rounded-lg sm:h-7" />
                <TableBones rows={8} columns={6} />
              </CardContent>
            </Card>
          }
        >
          {() =>
            students.length === 0 ? (
              <PickFirst>No active students in this class.</PickFirst>
            ) : (
              <Card className="bg-white dark:bg-card rounded-2xl">
                <CardContent className="pt-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="text-sm text-gray-500 flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      {students.length} student{students.length === 1 ? "" : "s"}
                      {selectedIds.size > 0 && ` · ${selectedIds.size} selected`}
                    </div>
                    <div className="flex gap-2">
                      <ProgressButton
                        pending={downloading === "selected"}
                        pendingLabel="Generating…"
                        variant="outline"
                        size="sm"
                        onClick={() => downloadBulk("selected")}
                        disabled={downloading !== null || selectedIds.size === 0}
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Download Selected ({selectedIds.size})
                      </ProgressButton>
                      <ProgressButton
                        pending={downloading === "all"}
                        pendingLabel="Generating…"
                        onClick={() => downloadBulk("all")}
                        disabled={downloading !== null}
                        className="bg-navy-900 text-white hover:bg-navy-900/90"
                        size="sm"
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Download Class ({students.length})
                      </ProgressButton>
                    </div>
                  </div>

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            checked={allSelected}
                            onCheckedChange={toggleAll}
                            aria-label="Select all"
                          />
                        </TableHead>
                        <TableHead className="w-14">SR</TableHead>
                        <TableHead className="w-24">Roll</TableHead>
                        <TableHead>Student Name</TableHead>
                        <TableHead>Father Name</TableHead>
                        <TableHead className="w-32">Admission No.</TableHead>
                        <TableHead className="w-32">Phone</TableHead>
                        <TableHead className="w-28 text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {students.map((s, idx) => (
                        <TableRow key={s.student_id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedIds.has(s.student_id)}
                              onCheckedChange={() => toggleOne(s.student_id)}
                            />
                          </TableCell>
                          <TableCell className="text-xs text-gray-500">
                            {idx + 1}
                          </TableCell>
                          <TableCell>{s.roll_number ?? "—"}</TableCell>
                          <TableCell className="font-medium">{s.full_name}</TableCell>
                          <TableCell className="text-sm text-gray-600 dark:text-gray-300">
                            {s.father_name ?? "—"}
                          </TableCell>
                          <TableCell className="text-xs">{s.admission_no}</TableCell>
                          <TableCell className="text-xs">
                            {s.phone ?? "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => downloadOne(s)}
                              disabled={downloadingOne === s.student_id}
                              aria-label={`Download admit card for ${s.full_name}`}
                            >
                              {downloadingOne === s.student_id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )
          }
        </SkeletonHandoff>
      )}

      {activeTemplates.length === 0 && (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 p-10 text-center">
          <p className="text-sm text-gray-500">
            No active admit card templates. Create one on the{" "}
            <span className="font-medium">Templates</span> tab first.
          </p>
        </div>
      )}
    </div>
  );
}
