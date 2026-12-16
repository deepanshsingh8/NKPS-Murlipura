"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { adminFetch, adminPatch, adminDelete } from "@nkps/shared/lib/admin-api";
import { Button } from "@nkps/shared/components/ui/button";
import { Input } from "@nkps/shared/components/ui/input";
import { Label } from "@nkps/shared/components/ui/label";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { HoldButton } from "@nkps/shared/components/ui/hold-button";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  CalendarClock,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
} from "@/components/exams/ExamPageHeader";
import { useExamScope } from "@/components/exams/ExamScope";
import type { Subject } from "@nkps/shared/types";
import { TableBones } from "@/components/exams/Bones";

interface ExamSchedule {
  id: string;
  exam_type_id: string;
  class_id: string;
  subject_id: string;
  exam_date: string;
  start_time: string | null;
  end_time: string | null;
  room: string | null;
  invigilator_teacher_id: string | null;
  sort_order: number;
  notes: string | null;
  subjects?: { id: string; name: string; code: string | null };
}

interface FormState {
  subject_id: string;
  exam_date: string;
  start_time: string;
  end_time: string;
  room: string;
  notes: string;
}

const emptyForm: FormState = {
  subject_id: "",
  exam_date: "",
  start_time: "",
  end_time: "",
  room: "",
  notes: "",
};

export default function TimetablePage() {
  const {
    classId: selectedClassId,
    examTypeId: selectedExamTypeId,
  } = useExamScope();
  const [allSubjects, setAllSubjects] = useState<Subject[]>([]);
  const [classSubjects, setClassSubjects] = useState<Subject[]>([]);
  const [schedules, setSchedules] = useState<ExamSchedule[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ExamSchedule | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<ExamSchedule | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchSubjects = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("subjects")
      .select("id, name, code, is_active, is_elective")
      .eq("is_active", true)
      .order("name", { ascending: true });
    setAllSubjects((data as Subject[]) ?? []);
  }, []);

  const latestLoad = useRef(0);
  const fetchSchedules = useCallback(async () => {
    const load = ++latestLoad.current;
    if (!selectedClassId || !selectedExamTypeId) {
      setSchedules([]);
      setLoadingSchedules(false);
      return;
    }
    setLoadingSchedules(true);
    const res = await adminFetch(
      `/api/exam-schedules?exam_type_id=${selectedExamTypeId}&class_id=${selectedClassId}`
    );
    if (load !== latestLoad.current) return;
    if (res.ok) {
      const { data } = (await res.json()) as { data: ExamSchedule[] };
      if (load !== latestLoad.current) return;
      setSchedules(data);
    } else {
      toast.error("Failed to load exam schedule");
    }
    setLoadingSchedules(false);
  }, [selectedClassId, selectedExamTypeId]);

  const latestSubjectsLoad = useRef(0);
  const fetchClassSubjects = useCallback(async () => {
    const load = ++latestSubjectsLoad.current;
    // Cleared first: the last class's subjects must not judge this one's slots.
    setClassSubjects([]);
    if (!selectedClassId) return;
    const supabase = createClient();
    const { data } = await supabase
      .from("class_subjects")
      .select("subjects(id, name, code, is_active, is_elective)")
      .eq("class_id", selectedClassId);
    if (load !== latestSubjectsLoad.current) return;
    if (data) {
      const subs = data
        .map((cs) => cs.subjects as unknown as Subject)
        .filter(Boolean);
      setClassSubjects(subs);
    }
  }, [selectedClassId]);

  useEffect(() => {
    void fetchSubjects();
  }, [fetchSubjects]);

  useEffect(() => {
    fetchSchedules();
    fetchClassSubjects();
  }, [fetchSchedules, fetchClassSubjects]);

  const usedSubjectIds = useMemo(
    () => new Set(schedules.map((s) => s.subject_id)),
    [schedules]
  );

  // Subjects we can still add = class subjects minus ones already scheduled.
  const availableSubjectsForAdd = useMemo(() => {
    return classSubjects.filter((s) => !usedSubjectIds.has(s.id));
  }, [classSubjects, usedSubjectIds]);

  // Slots left behind when a class's subject was swapped after the timetable was
  // made. They still print on the admit card, but nobody can enter marks for them.
  const strayIds = useMemo(() => {
    if (classSubjects.length === 0) return new Set<string>();
    const taught = new Set(classSubjects.map((s) => s.id));
    return new Set(
      schedules.filter((s) => !taught.has(s.subject_id)).map((s) => s.id)
    );
  }, [schedules, classSubjects]);

  // While editing, the subject is fixed, so offer exactly the one being edited.
  const subjectChoices: Pick<Subject, "id" | "name" | "code">[] = editing
    ? editing.subjects
      ? [editing.subjects]
      : allSubjects.filter((s) => s.id === editing.subject_id)
    : availableSubjectsForAdd;

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      subject_id: availableSubjectsForAdd[0]?.id ?? "",
    });
    setDialogOpen(true);
  };

  const openEdit = (s: ExamSchedule) => {
    setEditing(s);
    setForm({
      subject_id: s.subject_id,
      exam_date: s.exam_date,
      start_time: s.start_time?.slice(0, 5) ?? "",
      end_time: s.end_time?.slice(0, 5) ?? "",
      room: s.room ?? "",
      notes: s.notes ?? "",
    });
    setDialogOpen(true);
  };

  const save = async () => {
    if (!form.subject_id) {
      toast.error("Pick a subject.");
      return;
    }
    if (!form.exam_date) {
      toast.error("Exam date is required.");
      return;
    }
    if (form.start_time && form.end_time && form.end_time <= form.start_time) {
      toast.error("End time must be after start time.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        exam_type_id: selectedExamTypeId,
        class_id: selectedClassId,
        subject_id: form.subject_id,
        exam_date: form.exam_date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        room: form.room.trim() || null,
        notes: form.notes.trim() || null,
      };
      const res = editing
        ? await adminPatch(`/api/exam-schedules/${editing.id}`, payload)
        : await adminFetch("/api/exam-schedules", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const body = await res.json();
      if (!res.ok) {
        toast.error(body.error ?? "Failed to save");
        return;
      }
      toast.success(editing ? "Schedule updated" : "Schedule added");
      setDialogOpen(false);
      await fetchSchedules();
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const res = await adminDelete(
      `/api/exam-schedules/${deleteTarget.id}`,
      {}
    );
    const body = await res.json();
    if (!res.ok) {
      toast.error(body.error ?? "Failed to delete");
      return;
    }
    toast.success("Schedule deleted");
    setDeleteTarget(null);
    await fetchSchedules();
  };

  const subjectNameById = new Map(allSubjects.map((s) => [s.id, s]));

  // Header sort/filter accessors — mirror what the matching cell renders.
  const columns = useMemo<TableColumns<ExamSchedule>>(
    () => ({
      subject: {
        label: "Subject",
        value: (s) =>
          (s.subjects ?? subjectNameById.get(s.subject_id))?.name ?? null,
        filter: "text",
      },
      date: {
        label: "Date",
        value: (s) =>
          new Date(s.exam_date).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          }),
        sortValue: (s) => s.exam_date,
      },
      time: {
        label: "Time",
        value: (s) =>
          s.start_time && s.end_time
            ? `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`
            : s.start_time
              ? s.start_time.slice(0, 5)
              : null,
      },
      room: { label: "Room", value: (s) => s.room },
      notes: { label: "Notes", value: (s) => s.notes || null, filter: "text" },
    }),
    // subjectNameById is rebuilt each render from `allSubjects`; key the memo
    // off the source list rather than the derived Map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allSubjects]
  );

  const table = useTableControls({ rows: schedules, columns });

  const canAdd =
    selectedClassId && selectedExamTypeId && availableSubjectsForAdd.length > 0;

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Exam Timetable"
        description="Date, time and room for each subject's paper. Admit cards print this automatically."
      />
      <ExamScopeBar />

      {selectedClassId && selectedExamTypeId ? (
        <Card className="bg-white dark:bg-card rounded-2xl">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-4">
              <div className="text-sm text-gray-500">
                {schedules.length} subject
                {schedules.length === 1 ? "" : "s"} scheduled
              </div>
              <Button
                onClick={openCreate}
                disabled={!canAdd}
                className="bg-navy-900 text-white hover:bg-navy-900/90"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add subject
              </Button>
            </div>

            {!canAdd && availableSubjectsForAdd.length === 0 && schedules.length > 0 && (
              <p className="text-xs text-gray-500 mb-3">
                All class subjects have been scheduled for this exam.
              </p>
            )}

            {!loadingSchedules && strayIds.size > 0 && (
              <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {strayIds.size === 1
                    ? "One paper is for a subject this class does not take, so its marks cannot be entered."
                    : `${strayIds.size} papers are for subjects this class does not take, so their marks cannot be entered.`}{" "}
                  Delete it and add the right subject, or add the subject to the
                  class.
                </span>
              </p>
            )}

            <SkeletonHandoff
              loading={loadingSchedules}
              skeleton={<TableBones columns={5} />}
            >
              {() =>
                schedules.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 p-10 text-center">
                    <CalendarClock className="h-8 w-8 mx-auto mb-3 text-gray-400" />
                    <p className="text-sm text-gray-500">
                      No subjects scheduled yet for this class + exam.
                    </p>
                  </div>
                ) : (
                  <>
                  <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                    <TableFilterSummary
                      ctl={table}
                      total={schedules.length}
                      shown={table.rows.length}
                      className="mb-0 mr-auto"
                />
                    <TableExportButton
                      ctl={table}
                      filename="exam-timetable"
                      title="Exam Timetable"
                      featureKey="exam_timetable"
                    />
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <SortFilterHead ctl={table} col="subject" />
                        <SortFilterHead ctl={table} col="date" className="w-32" />
                        <SortFilterHead ctl={table} col="time" className="w-36" />
                        <SortFilterHead ctl={table} col="room" className="w-24" />
                        <SortFilterHead ctl={table} col="notes" />
                        <TableHead className="w-20 text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {table.rows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={6} className="py-10 text-center text-gray-500 dark:text-gray-400">
                            No slots match the column filters.
                          </TableCell>
                        </TableRow>
                      )}
                      {table.rows.map((s) => {
                        const subject =
                          s.subjects ?? subjectNameById.get(s.subject_id);
                        return (
                          <TableRow key={s.id}>
                            <TableCell className="font-medium">
                              {subject?.name ?? "—"}
                              {subject?.code && (
                                <span className="text-xs text-gray-500 ml-1">
                                  ({subject.code})
                                </span>
                              )}
                              {strayIds.has(s.id) && (
                                <span className="block text-xs font-normal text-amber-700 dark:text-amber-400">
                                  Not a subject of this class
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              {new Date(s.exam_date).toLocaleDateString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </TableCell>
                            <TableCell className="tabular-nums text-xs">
                              {s.start_time && s.end_time
                                ? `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`
                                : s.start_time
                                ? s.start_time.slice(0, 5)
                                : "—"}
                            </TableCell>
                            <TableCell>{s.room ?? "—"}</TableCell>
                            <TableCell className="text-xs text-gray-500 max-w-[240px] truncate">
                              {s.notes ?? ""}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => openEdit(s)}
                                  aria-label="Edit timetable slot"
                                  className="h-7 w-7 text-blue-600 dark:text-blue-400"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => setDeleteTarget(s)}
                                  aria-label="Delete timetable slot"
                                  className="h-7 w-7 text-red-600 dark:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                  </>
                )
              }
            </SkeletonHandoff>
          </CardContent>
        </Card>
      ) : (
        <PickFirst>Pick a class and an exam to see or fill its timetable.</PickFirst>
      )}

      {/* Add / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Schedule Entry" : "Add Schedule Entry"}
            </DialogTitle>
            <DialogDescription>
              Date, time, and room for a subject&apos;s paper in this class.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Subject</Label>
              <Select
                value={form.subject_id}
                items={subjectChoices.map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
                onValueChange={(v) => v && setForm({ ...form, subject_id: v })}
                disabled={Boolean(editing)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick subject" />
                </SelectTrigger>
                <SelectContent>
                  {subjectChoices.map((s) => (
                    <SelectItem key={s.id} value={s.id} label={s.name}>
                      {s.name}
                      {s.code ? ` (${s.code})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {editing && (
                <p className="text-[10px] text-gray-500">
                  To assign a different subject, delete this entry and create a
                  new one.
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label>Date</Label>
              <Input
                type="date"
                value={form.exam_date}
                onChange={(e) => setForm({ ...form, exam_date: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Start time</Label>
                <Input
                  type="time"
                  value={form.start_time}
                  onChange={(e) =>
                    setForm({ ...form, start_time: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>End time</Label>
                <Input
                  type="time"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Room (optional)</Label>
              <Input
                value={form.room}
                onChange={(e) => setForm({ ...form, room: e.target.value })}
                placeholder="e.g. Hall A"
              />
            </div>
            <div className="space-y-1">
              <Label>Notes (optional)</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="e.g. Bring scientific calculator"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={saving}
              className="bg-navy-900 text-white hover:bg-navy-900/90"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editing ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete dialog */}
      {deleteTarget && (
        <Dialog
          open={true}
          onOpenChange={(o) => !o && setDeleteTarget(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                Remove schedule entry?
              </DialogTitle>
              <DialogDescription>
                This removes the scheduled date/time for this subject. Marks
                entry for this subject is not affected.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <HoldButton onConfirm={confirmDelete}>
                Delete
              </HoldButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
