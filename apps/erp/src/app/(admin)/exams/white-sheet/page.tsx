"use client";

import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@nkps/shared/components/ui/card";
import { ProgressButton } from "@nkps/shared/components/ui/progress-button";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { saveResponse } from "@nkps/shared/lib/table-export";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
} from "@/components/exams/ExamPageHeader";
import { useExamScope } from "@/components/exams/ExamScope";
import type { WhiteSheetData } from "@/lib/white-sheet";
import { Bone, TableBones } from "@/components/exams/Bones";

export default function AdminWhiteSheetPage() {
  const { classId, examTypeId } = useExamScope();

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState<"pdf" | "csv" | null>(null);
  const [preview, setPreview] = useState<WhiteSheetData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!classId || !examTypeId) {
      setPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    async function load() {
      setLoadingPreview(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/white-sheet?class_id=${encodeURIComponent(
            classId
          )}&exam_type_id=${encodeURIComponent(examTypeId)}`
        );
        if (cancelled) return;
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? "Failed to load");
          setPreview(null);
          return;
        }
        const data = (await res.json()) as WhiteSheetData;
        if (!cancelled) setPreview(data);
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [classId, examTypeId]);

  async function handleDownload(format: "pdf" | "csv") {
    if (!classId || !examTypeId) return;
    setDownloading(format);
    try {
      const url = `/api/white-sheet/${format}?class_id=${encodeURIComponent(
        classId
      )}&exam_type_id=${encodeURIComponent(examTypeId)}`;
      const res = await fetch(url);
      const failure = await saveResponse(
        res,
        `white-sheet.${format}`,
        "Couldn't generate the white sheet"
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error("Couldn't download the white sheet. Check your connection and try again.");
    } finally {
      setDownloading(null);
    }
  }

  const canAct = Boolean(classId && examTypeId);
  const hasOptional = preview?.subjects.some((s) => s.role === "optional");
  const splitTotals = hasOptional && preview?.meta.show_extra_separately;

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="White Sheet"
        description="Every student's marks for one exam, with totals, percentage and grade."
        actions={
          <>
            <ProgressButton
              pending={downloading === "csv"}
              pendingLabel="Exporting…"
              variant="outline"
              onClick={() => handleDownload("csv")}
              disabled={!canAct || downloading !== null}
            >
              <FileSpreadsheet className="h-4 w-4 mr-2" />
              CSV
            </ProgressButton>
            <ProgressButton
              pending={downloading === "pdf"}
              pendingLabel="Generating…"
              onClick={() => handleDownload("pdf")}
              disabled={!canAct || downloading !== null}
            >
              <Download className="h-4 w-4 mr-2" />
              PDF
            </ProgressButton>
          </>
        }
      />
      <ExamScopeBar />

      {!canAct && <PickFirst>Pick a class and an exam to see the sheet.</PickFirst>}

      {error ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          </CardContent>
        </Card>
      ) : null}

      <SkeletonHandoff
        loading={canAct && loadingPreview}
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
          preview ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {preview.meta.class_name}
                  {preview.meta.section ? ` — ${preview.meta.section}` : ""} ·{" "}
                  {preview.meta.exam_name}
                </CardTitle>
                {!preview.meta.has_result_master ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                    No result master configured for this class/year — every subject
                    is treated as main.
                  </p>
                ) : null}
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
                        <th className="px-2 py-2 text-center border-r border-gray-200 dark:border-gray-800 w-12">
                          Roll
                        </th>
                        <th className="px-2 py-2 text-left border-r border-gray-200 dark:border-gray-800 min-w-[160px]">
                          Student
                        </th>
                        {preview.subjects.map((s) => (
                          <th
                            key={s.subject_id}
                            className={`px-2 py-2 text-center border-r border-gray-200 dark:border-gray-800 min-w-[60px] ${
                              s.role === "optional"
                                ? "bg-amber-50 dark:bg-amber-950/20"
                                : "bg-blue-50 dark:bg-blue-950/20"
                            }`}
                            title={s.name}
                          >
                            {s.code ?? s.name}
                          </th>
                        ))}
                        {splitTotals ? (
                          <>
                            <th className="px-2 py-2 text-right border-r border-gray-200 dark:border-gray-800">
                              Main
                            </th>
                            <th className="px-2 py-2 text-right border-r border-gray-200 dark:border-gray-800">
                              Optional
                            </th>
                            <th className="px-2 py-2 text-right border-r border-gray-200 dark:border-gray-800">
                              Total
                            </th>
                          </>
                        ) : (
                          <th className="px-2 py-2 text-right border-r border-gray-200 dark:border-gray-800">
                            Total
                          </th>
                        )}
                        <th className="px-2 py-2 text-right border-r border-gray-200 dark:border-gray-800">
                          %
                        </th>
                        <th className="px-2 py-2 text-center">Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              3 + preview.subjects.length + (splitTotals ? 3 : 1)
                            }
                            className="px-4 py-6 text-center text-gray-500 dark:text-gray-400"
                          >
                            No students enrolled.
                          </td>
                        </tr>
                      ) : (
                        preview.rows.map((r) => (
                          <tr
                            key={r.student_id}
                            className="border-b border-gray-100 dark:border-gray-900 hover:bg-gray-50 dark:hover:bg-gray-900/50"
                          >
                            <td className="px-2 py-1.5 text-center border-r border-gray-100 dark:border-gray-900">
                              {r.roll_number ?? ""}
                            </td>
                            <td className="px-2 py-1.5 border-r border-gray-100 dark:border-gray-900">
                              {r.full_name}
                            </td>
                            {preview.subjects.map((s) => {
                              const m = r.marks_by_subject[s.subject_id];
                              return (
                                <td
                                  key={s.subject_id}
                                  className="px-2 py-1.5 text-center border-r border-gray-100 dark:border-gray-900"
                                >
                                  {m === null || m === undefined ? (
                                    <span className="text-gray-300 dark:text-gray-700">
                                      —
                                    </span>
                                  ) : (
                                    m
                                  )}
                                </td>
                              );
                            })}
                            {splitTotals ? (
                              <>
                                <td className="px-2 py-1.5 text-right border-r border-gray-100 dark:border-gray-900">
                                  {r.main_obtained}
                                </td>
                                <td className="px-2 py-1.5 text-right border-r border-gray-100 dark:border-gray-900">
                                  {r.optional_obtained}
                                </td>
                                <td className="px-2 py-1.5 text-right font-medium border-r border-gray-100 dark:border-gray-900">
                                  {r.total_obtained}
                                </td>
                              </>
                            ) : (
                              <td className="px-2 py-1.5 text-right font-medium border-r border-gray-100 dark:border-gray-900">
                                {r.total_obtained}
                              </td>
                            )}
                            <td className="px-2 py-1.5 text-right border-r border-gray-100 dark:border-gray-900">
                              {r.percentage === null
                                ? "—"
                                : r.percentage.toFixed(1)}
                            </td>
                            <td className="px-2 py-1.5 text-center font-medium">
                              {r.grade ?? "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null
        }
      </SkeletonHandoff>
    </div>
  );
}
