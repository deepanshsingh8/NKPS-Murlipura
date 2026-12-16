"use client";

import { Fragment, useEffect, useState } from "react";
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
import type { GreenSheetData } from "@/lib/green-sheet";
import { Bone, TableBones } from "@/components/exams/Bones";

export default function AdminGreenSheetPage() {
  const { classId, yearId } = useExamScope();

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState<"pdf" | "csv" | null>(null);
  const [preview, setPreview] = useState<GreenSheetData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!classId || !yearId) {
      setPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    const year = yearId;
    async function load() {
      setLoadingPreview(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/green-sheet?class_id=${encodeURIComponent(
            classId
          )}&academic_year_id=${encodeURIComponent(year)}`
        );
        if (cancelled) return;
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? "Failed to load");
          setPreview(null);
          return;
        }
        const data = (await res.json()) as GreenSheetData;
        if (!cancelled) setPreview(data);
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [classId, yearId]);

  async function handleDownload(format: "pdf" | "csv") {
    if (!classId || !yearId) return;
    setDownloading(format);
    try {
      const url = `/api/green-sheet/${format}?class_id=${encodeURIComponent(
        classId
      )}&academic_year_id=${encodeURIComponent(yearId)}`;
      const res = await fetch(url);
      const failure = await saveResponse(
        res,
        `green-sheet.${format}`,
        "Couldn't generate the green sheet"
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error("Couldn't download the green sheet. Check your connection and try again.");
    } finally {
      setDownloading(null);
    }
  }

  const canAct = Boolean(classId && yearId);

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Green Sheet"
        description="The whole year for a class: every exam's total and the weighted final result."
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

      {!canAct && <PickFirst>Pick a class to see its year.</PickFirst>}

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
                  {preview.meta.academic_year_label}
                </CardTitle>
                {!preview.meta.has_result_master ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                    No result master configured — final-result columns will be
                    blank. Configure a result master on this class to populate
                    them.
                  </p>
                ) : null}
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-green-50 dark:bg-green-950/20 border-b border-gray-200 dark:border-gray-800">
                        <th
                          className="px-2 py-2 text-center border-r border-gray-200 dark:border-gray-800"
                          rowSpan={2}
                        >
                          Roll
                        </th>
                        <th
                          className="px-2 py-2 text-left border-r border-gray-200 dark:border-gray-800 min-w-[160px]"
                          rowSpan={2}
                        >
                          Student
                        </th>
                        {preview.exams.map((e) => (
                          <th
                            key={e.exam_type_id}
                            className="px-2 py-2 text-center border-r border-gray-200 dark:border-gray-800"
                            colSpan={2}
                          >
                            {e.exam_name}
                            {e.weightage ? (
                              <span className="text-[10px] text-gray-500 ml-1">
                                ({e.weightage}%)
                              </span>
                            ) : null}
                          </th>
                        ))}
                        <th
                          className="px-2 py-2 text-center bg-green-100 dark:bg-green-900/30"
                          colSpan={preview.meta.show_rank ? 3 : 2}
                        >
                          Final
                        </th>
                      </tr>
                      <tr className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 text-[11px]">
                        {preview.exams.map((e) => (
                          <Fragment key={e.exam_type_id}>
                            <th className="px-2 py-1.5 text-right border-r border-gray-200 dark:border-gray-800 font-normal text-gray-600 dark:text-gray-400">
                              Obt.
                            </th>
                            <th className="px-2 py-1.5 text-right border-r border-gray-200 dark:border-gray-800 font-normal text-gray-600 dark:text-gray-400">
                              %
                            </th>
                          </Fragment>
                        ))}
                        <th className="px-2 py-1.5 text-right border-r border-gray-200 dark:border-gray-800 font-normal text-gray-600 dark:text-gray-400 bg-green-50 dark:bg-green-950/20">
                          %
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-gray-200 dark:border-gray-800 font-normal text-gray-600 dark:text-gray-400 bg-green-50 dark:bg-green-950/20">
                          Grade
                        </th>
                        {preview.meta.show_rank ? (
                          <th className="px-2 py-1.5 text-center font-normal text-gray-600 dark:text-gray-400 bg-green-50 dark:bg-green-950/20">
                            Rank
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              2 +
                              preview.exams.length * 2 +
                              (preview.meta.show_rank ? 3 : 2)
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
                            {preview.exams.map((e) => {
                              const cell = r.per_exam[e.exam_type_id];
                              return (
                                <Fragment key={e.exam_type_id}>
                                  <td className="px-2 py-1.5 text-right border-r border-gray-100 dark:border-gray-900">
                                    {cell && cell.total_max > 0 ? (
                                      <span>
                                        {cell.total_obtained}
                                        <span className="text-gray-400">
                                          /{cell.total_max}
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="text-gray-300 dark:text-gray-700">
                                        —
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 text-right border-r border-gray-100 dark:border-gray-900">
                                    {cell && cell.percentage !== null
                                      ? cell.percentage.toFixed(1)
                                      : "—"}
                                  </td>
                                </Fragment>
                              );
                            })}
                            <td className="px-2 py-1.5 text-right font-medium border-r border-gray-100 dark:border-gray-900 bg-green-50/50 dark:bg-green-950/10">
                              {r.final
                                ? r.final.overall.main_total_pct.toFixed(1)
                                : "—"}
                            </td>
                            <td className="px-2 py-1.5 text-center border-r border-gray-100 dark:border-gray-900 bg-green-50/50 dark:bg-green-950/10">
                              {r.final?.overall.grade ?? "—"}
                            </td>
                            {preview.meta.show_rank ? (
                              <td className="px-2 py-1.5 text-center bg-green-50/50 dark:bg-green-950/10">
                                {r.final?.rank ?? "—"}
                              </td>
                            ) : null}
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
