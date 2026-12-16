"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { adminFetch, adminPatch } from "@nkps/shared/lib/admin-api";
import { useUrlState } from "@nkps/shared/lib/hooks/use-url-state";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import { Input } from "@nkps/shared/components/ui/input";
import { Button } from "@nkps/shared/components/ui/button";
import { Badge } from "@nkps/shared/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import {
    Loader2,
  Save,
  Trash2,
  Lock,
  Unlock,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  ActionDialog,
  type ActionRequest,
} from "@/components/exams/ActionDialog";
import {
  ExamPageHeader,
  ExamScopeBar,
} from "@/components/exams/ExamPageHeader";
import { useExamScope, useUnsavedChanges } from "@/components/exams/ExamScope";
import { Bone } from "@/components/exams/Bones";
import { SearchInput } from "@nkps/shared/components/ui/search-input";

interface StudentRow {
  id: string;
  full_name: string;
  admission_no: string;
  class_id: string | null;
  class_label: string | null;
}

interface SubjectResult {
  id: string;
  subject_id: string;
  subject_name: string;
  subject_code: string | null;
  marks_obtained: number;
  max_marks: number;
  grade: string | null;
  is_published: boolean;
  updated_at: string;
}

interface SubjectRosterEntry {
  subject_id: string;
  subject_name: string;
  subject_code: string | null;
}

interface ExamGroup {
  exam_type_id: string;
  exam_name: string;
  exam_max_marks: number;
  academic_year_name: string | null;
  academic_year_is_current: boolean;
  class_id: string;
  class_name: string;
  class_section: string | null;
  class_stream: string | null;
  subjects: SubjectResult[];
  subject_roster: SubjectRosterEntry[];
}

interface StudentDetailResponse {
  data: {
    student: {
      id: string;
      full_name: string;
      admission_no: string;
      photo_url: string | null;
      is_active: boolean;
    };
    primary_class: {
      id: string;
      name: string;
      section: string | null;
      stream: string | null;
    } | null;
    exams: ExamGroup[];
  };
}

function classLabel(name: string, section: string | null, stream: string | null): string {
  let label = section ? `${name} - ${section}` : name;
  if (stream) label += ` (${stream})`;
  return label;
}

function AdminResultsEditPageInner() {
  const {
    classId: selectedClassId,
    examTypeId: selectedExamTypeId,
    leaveSafely,
  } = useExamScope();

  const [allStudents, setAllStudents] = useState<StudentRow[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [query, setQuery] = useUrlState("q");

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudentDetailResponse["data"] | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [openExamId, setOpenExamId] = useState<string | null>(null);
  const [request, setRequest] = useState<ActionRequest | null>(null);
  // Set by "Save & next", so the cursor lands in the next student's first box.
  const [focusMarks, setFocusMarks] = useState(false);

  // Exams with typed marks that aren't saved yet.
  const [unsavedExams, setUnsavedExams] = useState<ReadonlySet<string>>(
    new Set()
  );
  const markUnsaved = useCallback((examId: string, unsaved: boolean) => {
    setUnsavedExams((prev) => {
      if (prev.has(examId) === unsaved) return prev;
      const next = new Set(prev);
      if (unsaved) next.add(examId);
      else next.delete(examId);
      return next;
    });
  }, []);
  useUnsavedChanges(unsavedExams.size > 0);

  // Bootstrap student list (current admin/editor scope already enforced by API).
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingStudents(true);
      const res = await adminFetch("/api/students");
      if (cancelled) return;
      if (!res.ok) {
        toast.error("Failed to load students");
        setLoadingStudents(false);
        return;
      }
      const body = (await res.json()) as {
        data: Array<{
          id: string;
          full_name: string;
          admission_no: string;
          class_id?: string | null;
          class_name?: string | null;
          class_section?: string | null;
        }>;
      };
      const rows: StudentRow[] = (body.data ?? []).map((s) => {
        const cl = s.class_name
          ? s.class_section
            ? `${s.class_name} - ${s.class_section}`
            : s.class_name
          : null;
        return {
          id: s.id,
          full_name: s.full_name,
          admission_no: s.admission_no,
          class_id: s.class_id ?? null,
          class_label: cl,
        };
      });
      setAllStudents(rows);
      setLoadingStudents(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Filtered student list. Two modes:
  //   - Class selected → list every student in that class (search narrows it).
  //   - No class → require ≥2 chars of free-form search (original behavior),
  //     so direct navigation to /edit still works without forcing a class pick.
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const queryFilter = (s: StudentRow) =>
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      s.admission_no.toLowerCase().includes(q);

    if (selectedClassId) {
      return allStudents
        .filter((s) => s.class_id === selectedClassId)
        .filter(queryFilter)
        .slice(0, 200);
    }
    if (q.length < 2) return [];
    return allStudents.filter(queryFilter).slice(0, 20);
  }, [allStudents, query, selectedClassId]);

  const latestLoad = useRef(0);
  const openStudentId = useRef<string | null>(null);
  const fetchDetail = useCallback(async (studentId: string) => {
    // A refresh after saving can come back once someone else is on screen.
    if (studentId !== openStudentId.current) return;
    const load = ++latestLoad.current;
    setLoadingDetail(true);
    try {
      const res = await adminFetch(
        `/api/results/by-student?student_id=${encodeURIComponent(studentId)}`
      );
      const body = await res.json().catch(() => ({}));
      if (load !== latestLoad.current) return;
      if (!res.ok) {
        toast.error(body.error ?? "Failed to load results");
        setDetail(null);
        return;
      }
      setDetail((body as StudentDetailResponse).data);
    } finally {
      if (load === latestLoad.current) setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    openStudentId.current = selectedStudentId;
    if (!selectedStudentId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDetail(null);
    void fetchDetail(selectedStudentId);
  }, [selectedStudentId, fetchDetail]);

  // Auto-open the right exam group: the pre-selected exam if the student has
  // results for it, otherwise the only exam (if there's just one). Reacts to
  // exam-type changes so flipping the selector pops the matching panel open.
  useEffect(() => {
    if (!detail) return;
    if (
      selectedExamTypeId &&
      detail.exams.some((e) => e.exam_type_id === selectedExamTypeId)
    ) {
      setOpenExamId(selectedExamTypeId);
      return;
    }
    if (detail.exams.length === 1) {
      setOpenExamId(detail.exams[0].exam_type_id);
    }
  }, [detail, selectedExamTypeId]);

  function openStudent(id: string | null, andFocus = false) {
    setFocusMarks(andFocus);
    setSelectedStudentId(id);
  }

  // Moving the shared bar to another class closes a student who isn't in it.
  if (selectedStudentId && selectedClassId) {
    const student = allStudents.find((s) => s.id === selectedStudentId);
    if (student && student.class_id !== selectedClassId) {
      setSelectedStudentId(null);
    }
  }

  // Previous / next walk the same list the student was picked from.
  const position = matches.findIndex((s) => s.id === selectedStudentId);
  const previous = position > 0 ? matches[position - 1] : null;
  const next = position >= 0 ? (matches[position + 1] ?? null) : null;

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Student Marks"
        description="Enter or correct any student's marks in any subject, whoever teaches it."
      />
      <ExamScopeBar anyClassLabel="All classes" anyExamLabel="All exams" />

      {!selectedStudentId ? (
        <Card>
          <CardContent className="pt-6">
            <SearchInput
              className="sm:w-80 sm:focus-within:w-[28rem] sm:data-filled:w-[28rem]"
              value={query}
              onValueChange={setQuery}
              placeholder="Search students…"
              hint={
                selectedClassId
                  ? "Filter by name or admission number…"
                  : "Type at least 2 characters of name or admission number…"
              }
              autoFocus
            />

            <SkeletonHandoff
              loading={loadingStudents}
              skeleton={
                <div className="mt-4 space-y-px">
                  {Array.from({ length: 8 }, (_, i) => (
                    <Bone key={i} className="h-14 rounded-md" />
                  ))}
                </div>
              }
            >
              {() =>
                !selectedClassId && query.trim().length < 2 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
                    {allStudents.length} students loaded. Pick a class to browse,
                    or type 2+ characters to search across all classes.
                  </p>
                ) : matches.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-4 py-2">
                    {selectedClassId
                      ? query.trim()
                        ? `No students in this class match "${query}".`
                        : "No students enrolled in this class."
                      : `No students match "${query}".`}
                  </p>
                ) : (
                  <div className="mt-4 rounded-md border border-gray-200 dark:border-border overflow-hidden">
                    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                      {matches.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedStudentId(s.id)}
                            className="w-full text-left px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/40 transition-colors flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-navy-900 dark:text-white truncate">
                                {s.full_name}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {s.admission_no}
                                {!selectedClassId && s.class_label
                                  ? ` · ${s.class_label}`
                                  : ""}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 text-gray-400 dark:text-gray-500 shrink-0" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              }
            </SkeletonHandoff>
          </CardContent>
        </Card>
      ) : !detail ? (
        <div className="flex h-64 items-center justify-center">
          {loadingDetail ? (
            <Loader2 className="h-8 w-8 animate-spin text-navy-900 dark:text-gold-500" />
          ) : (
            <div className="space-y-3 text-center text-sm text-gray-500 dark:text-gray-400">
              <p>Couldn&apos;t load this student&apos;s marks.</p>
              <div className="flex justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openStudent(null)}
                >
                  Back to the list
                </Button>
                <Button
                  size="sm"
                  onClick={() => void fetchDetail(selectedStudentId)}
                >
                  Try again
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="font-heading text-xl font-bold text-navy-900 dark:text-white">
                    {detail.student.full_name}
                  </div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {detail.student.admission_no}
                    {detail.primary_class
                      ? ` · ${classLabel(
                          detail.primary_class.name,
                          detail.primary_class.section,
                          detail.primary_class.stream
                        )}`
                      : ""}
                    {!detail.student.is_active ? " · inactive" : ""}
                    {position >= 0 && matches.length > 1
                      ? ` · ${position + 1} of ${matches.length}`
                      : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => leaveSafely(() => openStudent(null))}
                  >
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Pick a different student
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!previous}
                    title={previous?.full_name}
                    onClick={() =>
                      previous && leaveSafely(() => openStudent(previous.id))
                    }
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!next}
                    title={next?.full_name}
                    onClick={() =>
                      next && leaveSafely(() => openStudent(next.id))
                    }
                  >
                    Next
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {detail.exams.length === 0 ? (
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No exams to show. Either this student has no active class
                  this year, or no exams are set up for their class on{" "}
                  <Link
                    href="/exams/types"
                    className="text-blue-600 dark:text-blue-400 underline"
                  >
                    Exam Types
                  </Link>
                  .
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {detail.exams.map((ex) => (
                <ExamCard
                  key={`${detail.student.id}:${ex.exam_type_id}`}
                  exam={ex}
                  studentId={detail.student.id}
                  isOpen={openExamId === ex.exam_type_id}
                  onToggle={() =>
                    setOpenExamId(
                      openExamId === ex.exam_type_id ? null : ex.exam_type_id
                    )
                  }
                  onChanged={() => void fetchDetail(detail.student.id)}
                  onUnsaved={markUnsaved}
                  ask={setRequest}
                  focusMarks={focusMarks}
                  onNext={
                    next
                      ? () => {
                          const go = () => openStudent(next.id, true);
                          // This exam was just saved; only marks typed under
                          // another exam are worth asking about.
                          const others = [...unsavedExams].some(
                            (id) => id !== ex.exam_type_id
                          );
                          if (others) leaveSafely(go);
                          else go();
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          )}
        </>
      )}
      <ActionDialog request={request} onChange={setRequest} />
    </div>
  );
}

export default function AdminResultsEditPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-navy-900 dark:text-gold-500" />
        </div>
      }
    >
      <AdminResultsEditPageInner />
    </Suspense>
  );
}

interface ExamCardProps {
  exam: ExamGroup;
  studentId: string;
  isOpen: boolean;
  onToggle: () => void;
  onChanged: () => void;
  onUnsaved: (examId: string, unsaved: boolean) => void;
  ask: (request: ActionRequest) => void;
  focusMarks: boolean;
  /** Absent on the last student of the list. */
  onNext?: () => void;
}

function ExamCard({
  exam,
  studentId,
  isOpen,
  onToggle,
  onChanged,
  onUnsaved,
  ask,
  focusMarks,
  onNext,
}: ExamCardProps) {
  const publishedCount = exam.subjects.filter((s) => s.is_published).length;
  const totalCount = exam.subjects.length;
  const allPublished = totalCount > 0 && publishedCount === totalCount;

  // Subjects in the class roster that don't yet have a result row for this
  // exam — admin can add them.
  const missingSubjects = useMemo(() => {
    const have = new Set(exam.subjects.map((s) => s.subject_id));
    return exam.subject_roster.filter((s) => !have.has(s.subject_id));
  }, [exam.subjects, exam.subject_roster]);

  const [unlockingExam, setUnlockingExam] = useState(false);

  // Typed marks by subject, until saved. Held here for the whole exam so one
  // Save covers every box, and so unlocking or deleting one row doesn't wipe
  // what has been typed in the others.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const rows: MarkRow[] = [
    ...exam.subjects.map((s) => ({
      subject_id: s.subject_id,
      subject_name: s.subject_name,
      subject_code: s.subject_code,
      max: s.max_marks,
      saved: s,
    })),
    ...missingSubjects.map((s) => ({
      ...s,
      max: exam.exam_max_marks,
      saved: null,
    })),
  ];
  const changed = rows.flatMap((row) => {
    const typed = drafts[row.subject_id];
    if (typed === undefined || row.saved?.is_published) return [];
    // Compared as numbers: "08" and "8" are the same mark.
    const same = row.saved
      ? typed.trim() !== "" && Number(typed) === row.saved.marks_obtained
      : typed.trim() === "";
    if (same) return [];
    return [{ row, typed, problem: markProblem(typed, row) }];
  });
  const firstEditable = rows.find((row) => !row.saved?.is_published);
  const hasProblem = changed.some((c) => c.problem);
  const unsaved = changed.length > 0;

  const examId = exam.exam_type_id;
  useEffect(() => {
    onUnsaved(examId, unsaved);
    return () => onUnsaved(examId, false);
  }, [examId, unsaved, onUnsaved]);

  /** Saves every changed box. True when all of them went in. */
  async function saveAll(): Promise<boolean> {
    if (hasProblem) {
      toast.error("Fix the marks in red first");
      return false;
    }
    if (changed.length === 0) return true;
    setSaving(true);
    let count = 0;
    try {
      for (const { row, typed } of changed) {
        const res = await adminFetch("/api/results/by-student", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            student_id: studentId,
            class_id: exam.class_id,
            subject_id: row.subject_id,
            exam_type_id: examId,
            marks_obtained: Number(typed),
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(`${row.subject_name}: ${body.error ?? "Failed to save"}`);
          continue;
        }
        count++;
      }
    } catch {
      toast.error("Network error. Marks that didn't save are still in their boxes.");
    } finally {
      setSaving(false);
    }
    if (count > 0) {
      toast.success(`Saved ${count} mark${count === 1 ? "" : "s"}`);
    }
    return count === changed.length;
  }

  async function saveAndStay() {
    await saveAll();
    // Boxes that saved now match what comes back and stop counting as unsaved.
    onChanged();
  }

  async function saveAndNext() {
    if (await saveAll()) onNext?.();
    else onChanged();
  }

  async function unlockExam() {
    setUnlockingExam(true);
    try {
      const res = await adminPatch("/api/results/by-student", {
        scope: "exam",
        student_id: studentId,
        exam_type_id: exam.exam_type_id,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Failed to unlock");
        return false;
      }
      toast.success(`Unlocked ${body.affected} row(s)`);
      onChanged();
    } finally {
      setUnlockingExam(false);
    }
  }

  return (
    <Card>
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-gray-50 dark:hover:bg-gray-900/40 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          {isOpen ? (
            <ChevronDown className="h-4 w-4 text-gray-400 dark:text-gray-500 shrink-0" />
          ) : (
            <ChevronRight className="h-4 w-4 text-gray-400 dark:text-gray-500 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-medium text-navy-900 dark:text-white truncate">
              {exam.exam_name}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {classLabel(exam.class_name, exam.class_section, exam.class_stream)} ·{" "}
              {exam.academic_year_name && !exam.academic_year_is_current
                ? `${exam.academic_year_name} · `
                : ""}
              {totalCount} of {totalCount + missingSubjects.length} subjects entered · max {exam.exam_max_marks}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {allPublished ? (
            <Badge variant="outline" className="text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800">
              <Lock className="h-3 w-3 mr-1" />
              Published
            </Badge>
          ) : publishedCount > 0 ? (
            <Badge variant="outline" className="text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800">
              {publishedCount}/{totalCount} published
            </Badge>
          ) : (
            <Badge variant="outline">{totalCount > 0 ? "Draft" : "No marks"}</Badge>
          )}
        </div>
      </button>

      {isOpen ? (
        <CardContent className="pt-0">
          {publishedCount > 0 ? (
            <div className="rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-900/20 p-3 mb-4 flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <div className="text-xs">
                  <div className="font-medium">
                    {publishedCount} row{publishedCount === 1 ? "" : "s"} published
                  </div>
                  <div>
                    Published rows are locked. Unlock to edit; the published
                    marksheet will become inconsistent until you re-publish from{" "}
                    <Link
                      href="/exams/publish"
                      className="underline"
                    >
                      Publish &amp; Finalize
                    </Link>
                    .
                  </div>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  ask({
                    title: `Unlock ${exam.exam_name} for this student?`,
                    description:
                      "Their marks for this exam will be hidden from the student and parent portals until you publish again from Publish & Finalize.",
                    confirmLabel: "Unlock all",
                    run: unlockExam,
                  })
                }
                disabled={unlockingExam}
                className="shrink-0"
              >
                {unlockingExam ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 mr-1.5" />
                )}
                Unlock all in this exam
              </Button>
            </div>
          ) : null}

          {totalCount + missingSubjects.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              No subjects are assigned to this class yet. Assign them on{" "}
              <Link
                href="/academics/subjects"
                className="text-blue-600 dark:text-blue-400 underline"
              >
                Subjects
              </Link>
              .
            </p>
          ) : (
          // noValidate: markProblem is the check. The browser's own would refuse
          // a mark like 33.33 for not being a multiple of the arrows' step.
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void saveAndStay();
            }}
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead className="w-32 text-right">Obtained</TableHead>
                    <TableHead className="w-24 text-right">Max</TableHead>
                    <TableHead className="w-20 text-center">Grade</TableHead>
                    <TableHead className="w-28 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <SubjectRow
                      key={row.subject_id}
                      row={row}
                      typed={drafts[row.subject_id]}
                      problem={
                        changed.find((c) => c.row.subject_id === row.subject_id)
                          ?.problem ?? null
                      }
                      examMaxMarks={exam.exam_max_marks}
                      disabled={saving}
                      autoFocus={
                        focusMarks && row.subject_id === firstEditable?.subject_id
                      }
                      onType={(value) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.subject_id]: value,
                        }))
                      }
                      onRemoved={() => {
                        setDrafts((prev) => {
                          const rest = { ...prev };
                          delete rest[row.subject_id];
                          return rest;
                        });
                        onChanged();
                      }}
                      onChanged={onChanged}
                      ask={ask}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
            {firstEditable && (
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <span
                  className="mr-auto text-xs text-gray-500 dark:text-gray-400"
                  aria-live="polite"
                >
                  {unsaved
                    ? `${changed.length} unsaved mark${changed.length === 1 ? "" : "s"}`
                    : ""}
                </span>
                <Button
                  type="submit"
                  variant={onNext ? "outline" : "default"}
                  disabled={!unsaved || hasProblem || saving}
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-2" />
                  )}
                  Save marks
                </Button>
                {onNext && (
                  <Button
                    type="button"
                    onClick={() => void saveAndNext()}
                    disabled={!unsaved || hasProblem || saving}
                  >
                    Save &amp; next student
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                )}
              </div>
            )}
          </form>
          )}
        </CardContent>
      ) : null}
    </Card>
  );
}

/** One box in the marks table: a subject, with or without a mark yet. */
interface MarkRow extends SubjectRosterEntry {
  max: number;
  saved: SubjectResult | null;
}

/** What is wrong with a typed mark, or null if it can be saved. */
function markProblem(typed: string, row: MarkRow): string | null {
  if (typed.trim() === "") return "Use the bin to remove a mark";
  const value = Number(typed);
  if (Number.isNaN(value) || value < 0) return "Must be 0 or more";
  if (value > row.max) return `Can't be more than ${row.max}`;
  return null;
}

interface SubjectRowProps {
  row: MarkRow;
  typed: string | undefined;
  problem: string | null;
  examMaxMarks: number;
  disabled: boolean;
  autoFocus: boolean;
  onType: (value: string) => void;
  onRemoved: () => void;
  onChanged: () => void;
  ask: (request: ActionRequest) => void;
}

function SubjectRow({
  row,
  typed,
  problem,
  examMaxMarks,
  disabled,
  autoFocus,
  onType,
  onRemoved,
  onChanged,
  ask,
}: SubjectRowProps) {
  const [unlocking, setUnlocking] = useState(false);
  const { saved } = row;

  async function remove(resultId: string) {
    const res = await adminFetch(
      `/api/results/by-student?id=${encodeURIComponent(resultId)}`,
      { method: "DELETE" }
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(body.error ?? "Failed to delete");
      return false;
    }
    toast.success("Deleted");
    onRemoved();
  }

  async function unlock(resultId: string) {
    setUnlocking(true);
    try {
      const res = await adminPatch("/api/results/by-student", {
        scope: "row",
        result_id: resultId,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Failed to unlock");
        return;
      }
      toast.success("Unlocked");
      onChanged();
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium text-navy-900 dark:text-white">
          {row.subject_name}
        </div>
        <div className="text-[11px] text-gray-500 dark:text-gray-400">
          {[row.subject_code, saved ? null : "not entered yet"]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </TableCell>
      <TableCell className="text-right">
        <Input
          type="number"
          min={0}
          max={row.max}
          step="0.5"
          aria-label={`${row.subject_name} marks`}
          aria-invalid={problem ? true : undefined}
          className="h-8 text-xs text-right"
          value={typed ?? (saved ? String(saved.marks_obtained) : "")}
          onChange={(e) => onType(e.target.value)}
          disabled={saved?.is_published || disabled}
          placeholder="—"
          autoFocus={autoFocus}
        />
        {problem && (
          <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">
            {problem}
          </div>
        )}
      </TableCell>
      <TableCell className="text-right text-sm text-gray-600 dark:text-gray-300">
        {row.max}
        {row.max !== examMaxMarks ? (
          <div className="text-[10px] text-amber-600 dark:text-amber-400">
            (exam max {examMaxMarks})
          </div>
        ) : null}
      </TableCell>
      <TableCell className="text-center">
        {saved?.grade ? (
          <Badge variant="outline">{saved.grade}</Badge>
        ) : (
          <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
        )}
      </TableCell>
      <TableCell className="text-right">
        {saved?.is_published ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void unlock(saved.id)}
            disabled={unlocking}
          >
            {unlocking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5">Unlock</span>
          </Button>
        ) : saved ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Delete ${row.subject_name} mark`}
            onClick={() =>
              ask({
                title: `Delete the ${row.subject_name} mark?`,
                description:
                  "This student will have no mark for this subject in this exam.",
                confirmLabel: "Delete",
                destructive: true,
                hold: true,
                run: () => remove(saved.id),
              })
            }
            disabled={disabled}
            className="text-red-600 dark:text-red-400 hover:text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
