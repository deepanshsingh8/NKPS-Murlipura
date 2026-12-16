"use client";

import { useEffect, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nkps/shared/components/ui/select";
import { ProgressButton } from "@nkps/shared/components/ui/progress-button";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { saveResponse } from "@nkps/shared/lib/table-export";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
  ScopeField,
} from "@/components/exams/ExamPageHeader";
import { useExamScope } from "@/components/exams/ExamScope";
import type { Subject } from "@nkps/shared/types";

export default function AdminBlankMarksListPage() {
  const { classId, examTypeId } = useExamScope();
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [subjectId, setSubjectId] = useState("");

  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!classId) {
      setSubjects([]);
      setSubjectId("");
      return;
    }

    let cancelled = false;
    async function fetchSubjects() {
      setLoadingSubjects(true);
      const supabase = createClient();
      const { data } = await supabase
        .from("class_subjects")
        .select("subject_id, subjects(id, name, code, is_active)")
        .eq("class_id", classId);
      if (cancelled) return;

      const subs = (data ?? [])
        .map((cs) => cs.subjects as unknown as Subject)
        .filter((s): s is Subject => Boolean(s) && s.is_active !== false)
        .sort((a, b) => a.name.localeCompare(b.name));

      setSubjects(subs);
      setSubjectId("");
      setLoadingSubjects(false);
    }
    fetchSubjects();
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const canDownload = Boolean(classId && examTypeId && subjectId);

  async function handleDownload() {
    if (!canDownload) return;
    setDownloading(true);
    try {
      const url = `/api/blank-marks-list/pdf?class_id=${encodeURIComponent(
        classId
      )}&exam_type_id=${encodeURIComponent(
        examTypeId
      )}&subject_id=${encodeURIComponent(subjectId)}`;
      const res = await fetch(url);
      const failure = await saveResponse(
        res,
        "blank-marks-list.pdf",
        "Couldn't generate the marks list"
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error("Couldn't download the marks list. Check your connection and try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Blank Marks List"
        description="A printable class list with an empty marks column, to fill in by hand while checking papers."
        actions={
          <ProgressButton
            pending={downloading}
            pendingLabel="Generating…"
            onClick={handleDownload}
            disabled={!canDownload || downloading}
          >
            <Download className="h-4 w-4 mr-2" />
            Download PDF
          </ProgressButton>
        }
      />
      <ExamScopeBar>
        <ScopeField label="Subject">
          <Select
            value={subjectId}
            onValueChange={(v) => setSubjectId(v ?? "")}
            disabled={!classId || loadingSubjects}
            items={subjects.map((s) => ({
              value: s.id,
              label: `${s.name}${s.code ? ` (${s.code})` : ""}`,
            }))}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={
                  !classId
                    ? "Pick class first"
                    : loadingSubjects
                      ? "Loading…"
                      : subjects.length === 0
                        ? "No subjects"
                        : "Select subject"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {subjects.map((s) => (
                <SelectItem
                  key={s.id}
                  value={s.id}
                  label={`${s.name}${s.code ? ` (${s.code})` : ""}`}
                >
                  {s.name}
                  {s.code ? ` (${s.code})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ScopeField>
      </ExamScopeBar>

      {!canDownload && (
        <PickFirst>
          Pick a class, an exam and a subject, then download the list.
        </PickFirst>
      )}
    </div>
  );
}
