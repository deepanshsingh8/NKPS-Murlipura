"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { useUrlState } from "@nkps/shared/lib/hooks/use-url-state";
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
import { Button } from "@nkps/shared/components/ui/button";
import { Badge } from "@nkps/shared/components/ui/badge";
import { toast } from "sonner";
import { Save, Loader2, Sparkles } from "lucide-react";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
  ScopeField,
} from "@/components/exams/ExamPageHeader";
import { useExamScope, useUnsavedChanges } from "@/components/exams/ExamScope";

interface EnrolledStudent {
  student_id: string;
  roll_number: number | null;
  full_name: string;
}

interface ParentSubject {
  id: string;
  name: string;
}

interface SubSubject {
  id: string;
  parent_subject_id: string;
  name: string;
  grade_scale_id: string | null;
}

interface GradeBandLite {
  label: string;
  sort_order: number;
}

type EntriesMap = Record<string, string>;
const cellKey = (studentId: string, subSubjectId: string) =>
  `${studentId}::${subSubjectId}`;

export default function AdminNonScholasticAssessmentsPage() {
  const {
    classId: selectedClassId,
    examTypeId: selectedExamTypeId,
    leaveSafely,
  } = useExamScope();
  const [parentSubjects, setParentSubjects] = useState<ParentSubject[]>([]);
  const [students, setStudents] = useState<EnrolledStudent[]>([]);
  const [subSubjects, setSubSubjects] = useState<SubSubject[]>([]);

  // Filter state lives in the URL so back-navigation restores it (UX-1).
  const [selectedParentSubjectId, setSelectedParentSubjectId] = useUrlState("subject_id");

  const [entries, setEntries] = useState<EntriesMap>({});
  // What the server holds for this grid. Save sends only the cells that
  // differ, so a colleague's grades are never overwritten by a stale screen.
  const [savedEntries, setSavedEntries] = useState<EntriesMap>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const [bandsByScale, setBandsByScale] = useState<Record<string, GradeBandLite[]>>({});
  const [defaultScaleId, setDefaultScaleId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  useUnsavedChanges(unsaved);

  useEffect(() => {
    async function bootstrap() {
      const supabase = createClient();

      const { data: ps } = await supabase
        .from("non_scholastic_subjects")
        .select("id, name")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      setParentSubjects((ps ?? []) as ParentSubject[]);

      const { data: defScale } = await supabase
        .from("grade_scales")
        .select("id")
        .eq("scope", "non_scholastic")
        .eq("is_default", true)
        .maybeSingle();
      setDefaultScaleId((defScale?.id as string | undefined) ?? null);

      setLoading(false);
    }
    bootstrap();
  }, []);

  useEffect(() => {
    if (!selectedParentSubjectId) {
      setSubSubjects([]);
      return;
    }
    let cancelled = false;
    async function fetchSubs() {
      const supabase = createClient();
      const { data } = await supabase
        .from("non_scholastic_sub_subjects")
        .select("id, parent_subject_id, name, grade_scale_id")
        .eq("parent_subject_id", selectedParentSubjectId)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (cancelled) return;
      // Some indicators are only for certain classes (set on the
      // Non-Scholastic master). Leave out the ones this class doesn't have.
      let subs = (data ?? []) as SubSubject[];
      if (selectedClassId && subs.length > 0) {
        const { data: links } = await supabase
          .from("non_scholastic_sub_subject_classes")
          .select("sub_subject_id, class_id")
          .in("sub_subject_id", subs.map((s) => s.id));
        if (cancelled) return;
        const limited = new Set((links ?? []).map((l) => l.sub_subject_id as string));
        const forThisClass = new Set(
          (links ?? [])
            .filter((l) => l.class_id === selectedClassId)
            .map((l) => l.sub_subject_id as string)
        );
        subs = subs.filter((s) => !limited.has(s.id) || forThisClass.has(s.id));
      }
      setSubSubjects(subs);

      const scaleIds = new Set<string>();
      for (const s of subs) {
        scaleIds.add(s.grade_scale_id ?? (defaultScaleId ?? ""));
      }
      scaleIds.delete("");
      if (scaleIds.size === 0) {
        setBandsByScale({});
        return;
      }
      const { data: bands } = await supabase
        .from("grade_bands")
        .select("grade_scale_id, label, sort_order")
        .in("grade_scale_id", Array.from(scaleIds))
        .order("sort_order", { ascending: true });
      const bs: Record<string, GradeBandLite[]> = {};
      for (const b of bands ?? []) {
        const sid = b.grade_scale_id as string;
        if (!bs[sid]) bs[sid] = [];
        bs[sid].push({ label: b.label as string, sort_order: b.sort_order as number });
      }
      setBandsByScale(bs);
    }
    fetchSubs();
    return () => {
      cancelled = true;
    };
  }, [selectedParentSubjectId, selectedClassId, defaultScaleId]);

  const latestLoad = useRef(0);
  const fetchStudentsAndGrid = useCallback(async () => {
    // A slow answer for the class just left must not land on this one: Save
    // sends whatever students are in the grid under the class in the picker.
    const load = ++latestLoad.current;
    setUnsaved(false);
    if (!selectedClassId || !selectedExamTypeId || !selectedParentSubjectId) {
      setStudents([]);
      setEntries({});
      setLoadingGrid(false);
      return;
    }
    setLoadingGrid(true);
    setLoadFailed(false);
    const supabase = createClient();

    const { data: enrollments, error: enrollErr } = await supabase
      .from("student_enrollments")
      .select("student_id, roll_number, students(full_name)")
      .eq("class_id", selectedClassId)
      .eq("status", "active")
      .order("roll_number", { ascending: true });
    if (load !== latestLoad.current) return;

    if (enrollErr) {
      setStudents([]);
      setLoadFailed(true);
      setLoadingGrid(false);
      return;
    }

    const enrolled: EnrolledStudent[] = (enrollments ?? []).map((e) => ({
      student_id: e.student_id as string,
      roll_number: (e.roll_number as number | null) ?? null,
      full_name:
        (e.students as unknown as { full_name: string })?.full_name ?? "Unknown",
    }));
    setStudents(enrolled);

    if (subSubjects.length > 0) {
      const res = await fetch(
        `/api/non-scholastic-assessments?class_id=${encodeURIComponent(
          selectedClassId
        )}&exam_type_id=${encodeURIComponent(selectedExamTypeId)}`
      ).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (load !== latestLoad.current) return;
      // Showing blank cells here would invite a Save that clears every grade.
      if (!body) {
        setStudents([]);
        setLoadFailed(true);
        setLoadingGrid(false);
        return;
      }
      const shown = new Set(subSubjects.map((s) => s.id));
      const existing = (
        body.data as Array<{
          student_id: string;
          sub_subject_id: string;
          grade_label: string;
        }>
      ).filter((r) => shown.has(r.sub_subject_id));
      const next: EntriesMap = {};
      for (const row of existing) {
        next[cellKey(row.student_id, row.sub_subject_id)] = row.grade_label;
      }
      setEntries(next);
      setSavedEntries(next);
    } else {
      setEntries({});
      setSavedEntries({});
    }

    setLoadingGrid(false);
  }, [selectedClassId, selectedExamTypeId, selectedParentSubjectId, subSubjects]);

  useEffect(() => {
    fetchStudentsAndGrid();
  }, [fetchStudentsAndGrid]);

  const scaleForSub = useCallback(
    (sub: SubSubject): string | null => sub.grade_scale_id ?? defaultScaleId,
    [defaultScaleId]
  );

  const labelsForSub = useCallback(
    (sub: SubSubject): string[] => {
      const scaleId = scaleForSub(sub);
      if (!scaleId) return [];
      return (bandsByScale[scaleId] ?? []).map((b) => b.label);
    },
    [bandsByScale, scaleForSub]
  );

  const handleCellChange = (studentId: string, subSubjectId: string, label: string) => {
    setUnsaved(true);
    setEntries((prev) => ({
      ...prev,
      [cellKey(studentId, subSubjectId)]: label,
    }));
  };

  const totalCells = students.length * subSubjects.length;
  const filledCells = useMemo(() => {
    let n = 0;
    for (const s of students) {
      for (const sub of subSubjects) {
        if (entries[cellKey(s.student_id, sub.id)]) n++;
      }
    }
    return n;
  }, [entries, students, subSubjects]);

  async function handleSave() {
    if (!selectedClassId || !selectedExamTypeId) return;
    const payloadEntries: Array<{
      student_id: string;
      sub_subject_id: string;
      grade_label: string | null;
    }> = [];
    for (const s of students) {
      for (const sub of subSubjects) {
        const key = cellKey(s.student_id, sub.id);
        const val = entries[key] ?? "";
        // A cleared cell is sent as null so the server deletes it.
        if (val === (savedEntries[key] ?? "")) continue;
        payloadEntries.push({
          student_id: s.student_id,
          sub_subject_id: sub.id,
          grade_label: val ? val : null,
        });
      }
    }

    if (payloadEntries.length === 0) {
      toast.info("Nothing has changed");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/non-scholastic-assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          class_id: selectedClassId,
          exam_type_id: selectedExamTypeId,
          entries: payloadEntries,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to save assessments");
        return;
      }
      setUnsaved(false);
      setSavedEntries(entries);
      toast.success(
        `Saved ${data.saved ?? 0} · cleared ${data.cleared ?? 0}`
      );
    } catch {
      toast.error("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Non-Scholastic Grades"
        description="Grades for co-scholastic areas such as discipline, arts and sports. Teachers enter these too; here you can fill or correct any class."
      />
      <ExamScopeBar>
        <ScopeField label="Co-scholastic subject">
          <Select
            value={selectedParentSubjectId}
            items={parentSubjects.map((p) => ({ value: p.id, label: p.name }))}
            onValueChange={(v) =>
              v && leaveSafely(() => setSelectedParentSubjectId(v))
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select subject" />
            </SelectTrigger>
            <SelectContent>
              {parentSubjects.map((p) => (
                <SelectItem key={p.id} value={p.id} label={p.name}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ScopeField>
      </ExamScopeBar>

      {!(selectedClassId && selectedExamTypeId && selectedParentSubjectId) && (
        <PickFirst>
          Pick a class, an exam and a co-scholastic subject to open the grid.
        </PickFirst>
      )}

      {selectedClassId && selectedExamTypeId && selectedParentSubjectId && (
        <Card className="bg-white dark:bg-card rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle className="text-navy-900 dark:text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-500" />
                Grade Grid
              </CardTitle>
              {totalCells > 0 && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {filledCells} of {totalCells} cells filled
                </p>
              )}
            </div>
            <Button
              onClick={handleSave}
              disabled={saving || loadingGrid || students.length === 0 || subSubjects.length === 0}
              className="bg-navy-900 text-white hover:bg-navy-900/90"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Save All
            </Button>
          </CardHeader>
          <CardContent>
            {loadingGrid ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : loadFailed ? (
              <p className="text-center text-red-600 dark:text-red-400 py-12">
                Could not load what is already saved, so nothing is shown.
                Refresh the page to try again.
              </p>
            ) : subSubjects.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 py-12">
                No active sub-subjects configured for this co-scholastic subject.
              </p>
            ) : students.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 py-12">
                No active enrollments found for this class.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">Roll</TableHead>
                      <TableHead className="min-w-[220px]">Student</TableHead>
                      {subSubjects.map((sub) => (
                        <TableHead key={sub.id} className="min-w-[150px]">
                          <div className="flex items-center gap-1">
                            {sub.name}
                            {!sub.grade_scale_id && (
                              <Badge variant="outline" className="text-[9px] tracking-wide">
                                default
                              </Badge>
                            )}
                          </div>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.map((student) => (
                      <TableRow key={student.student_id}>
                        <TableCell className="font-medium">
                          {student.roll_number ?? "-"}
                        </TableCell>
                        <TableCell>{student.full_name}</TableCell>
                        {subSubjects.map((sub) => {
                          const labels = labelsForSub(sub);
                          const current = entries[cellKey(student.student_id, sub.id)] ?? "";
                          return (
                            <TableCell key={sub.id}>
                              <Select
                                value={current}
                                items={[
                                  { value: "", label: "—" },
                                  ...labels.map((l) => ({ value: l, label: l })),
                                ]}
                                onValueChange={(v) =>
                                  handleCellChange(student.student_id, sub.id, v ?? "")
                                }
                              >
                                <SelectTrigger className="w-full h-8 text-sm">
                                  <SelectValue placeholder="—" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="" label="—">
                                    —
                                  </SelectItem>
                                  {labels.map((l) => (
                                    <SelectItem key={l} value={l} label={l}>
                                      {l}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
