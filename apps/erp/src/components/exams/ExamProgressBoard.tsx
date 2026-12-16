"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Circle, CircleDashed } from "lucide-react";
import { Button } from "@nkps/shared/components/ui/button";
import { adminFetch } from "@nkps/shared/lib/admin-api";
import { cn, formatClassName } from "@nkps/shared/lib/utils";
import type { ExamClassProgress } from "@/app/api/exams/progress/route";
import { PickFirst } from "./ExamPageHeader";
import { useExamScope } from "./ExamScope";
import { useCanOpen } from "./useCanOpen";

type Stage = "done" | "partial" | "none";

/** done / some / nothing, given how many of `total` are in. */
function stageOf(count: number, total: number): Stage {
  if (count === 0) return "none";
  return count >= total ? "done" : "partial";
}

/**
 * Every class against the four things an exam needs, for the exam in the
 * picker. Each cell opens the screen that moves it along, with that class and
 * exam already chosen.
 */
export function ExamProgressBoard() {
  const {
    session,
    classes,
    examTypeId,
    selectedExam,
    loading,
    examTypes,
    hrefWithScope,
  } = useExamScope();
  const canOpen = useCanOpen();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    examTypeId: string;
    rows: ExamClassProgress[] | null;
  } | null>(null);

  useEffect(() => {
    if (!examTypeId) return;
    let cancelled = false;
    adminFetch(
      `/api/exams/progress?exam_type_id=${encodeURIComponent(examTypeId)}`
    )
      .then(async (res) =>
        res.ok
          ? ((await res.json()) as { data: ExamClassProgress[] }).data
          : null
      )
      .catch(() => null)
      .then((rows) => {
        if (!cancelled) setResult({ examTypeId, rows });
      });
    return () => {
      cancelled = true;
    };
  }, [examTypeId, attempt]);

  if (loading) return <PickFirst>Loading…</PickFirst>;
  if (examTypes.length === 0) {
    return (
      <PickFirst>
        No exams are set up for this session yet. Start with Exam Types below.
      </PickFirst>
    );
  }
  if (!examTypeId) {
    return (
      <PickFirst>Pick an exam to see where every class stands.</PickFirst>
    );
  }
  if (!result || result.examTypeId !== examTypeId) {
    return <PickFirst>Loading…</PickFirst>;
  }
  if (!result.rows) {
    return (
      <PickFirst>
        <p>Couldn&apos;t load this exam&apos;s progress.</p>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => setAttempt((n) => n + 1)}
        >
          Try again
        </Button>
      </PickFirst>
    );
  }

  const byId = new Map(result.rows.map((r) => [r.class_id, r]));
  const rows = classes.flatMap((cls) => {
    const progress = byId.get(cls.id);
    return progress ? [{ cls, progress }] : [];
  });
  if (rows.length === 0) {
    return <PickFirst>No class sits this exam.</PickFirst>;
  }

  const published = rows.filter(
    ({ progress: p }) => p.entries > 0 && p.published === p.entries
  ).length;

  return (
    <section
      aria-label={`Progress of ${selectedExam?.name ?? "this exam"}`}
      className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-border dark:bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3 dark:border-border">
        <h2 className="font-heading text-base font-semibold text-navy-900 dark:text-white">
          {selectedExam?.name}
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {published} of {rows.length} class{rows.length === 1 ? "" : "es"}{" "}
          published
        </p>
      </div>
      <div
        aria-hidden
        className="hidden gap-3 border-b border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 sm:grid sm:grid-cols-[9rem_repeat(4,minmax(0,1fr))] dark:border-border dark:text-gray-400"
      >
        <span>Class</span>
        <span>Timetable</span>
        <span>Marks</span>
        <span>Shown to parents</span>
        <span>Finalized</span>
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-border">
        {rows.map(({ cls, progress: p }) => {
          const cell = (href: string) =>
            canOpen(href) ? hrefWithScope(href, { classId: cls.id }) : null;
          const waiting = p.waiting_for.join(", ");
          return (
            <li
              key={cls.id}
              className="px-4 py-3 sm:grid sm:grid-cols-[9rem_repeat(4,minmax(0,1fr))] sm:items-center sm:gap-3 sm:py-1.5"
            >
              <span className="block pb-1 text-sm font-medium text-navy-900 sm:pb-0 dark:text-white">
                {formatClassName(cls)}
              </span>
              <Cell
                label="Timetable"
                href={cell("/exams/timetable")}
                stage={stageOf(p.scheduled, p.subjects)}
                text={
                  p.scheduled === 0
                    ? "Not set"
                    : `${p.scheduled} of ${Math.max(p.subjects, p.scheduled)} papers`
                }
              />
              <Cell
                label="Marks"
                // Marks are only entered in the running session; for another
                // year the results screen is the one that can show them.
                href={cell(
                  session.isCurrentSession
                    ? "/exams/results/edit"
                    : "/exams/results"
                )}
                stage={stageOf(p.subjects_with_marks, p.subjects)}
                text={
                  p.subjects_with_marks === 0
                    ? "Not started"
                    : `${p.subjects_with_marks} of ${p.subjects} subjects`
                }
                detail={
                  p.subjects_with_marks > 0 && waiting
                    ? `No marks yet in ${waiting}`
                    : undefined
                }
              />
              <Cell
                label="Shown to parents"
                href={cell("/exams/publish")}
                stage={p.entries === 0 ? "none" : stageOf(p.published, p.entries)}
                text={
                  p.published === 0
                    ? "Not published"
                    : p.published < p.entries
                      ? "Partly published"
                      : "Published"
                }
              />
              <Cell
                label="Finalized"
                href={cell("/exams/publish")}
                stage={stageOf(p.finalized, p.students)}
                text={
                  p.finalized === 0
                    ? "Not finalized"
                    : p.students > 0
                      ? `${p.finalized} of ${Math.max(p.students, p.finalized)} students`
                      : `${p.finalized} students`
                }
              />
            </li>
          );
        })}
      </ul>
      <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500 dark:border-border dark:text-gray-400">
        A subject counts under Marks once at least one student has a mark in it.
      </p>
    </section>
  );
}

const STAGE_ICON = { done: Check, partial: CircleDashed, none: Circle } as const;

function Cell({
  label,
  href,
  stage,
  text,
  detail,
}: {
  /** Repeated beside the value on phones, where there is no header row. */
  label: string;
  /** Null when this user may not open the screen behind it. */
  href: string | null | undefined;
  stage: Stage;
  text: string;
  detail?: string;
}) {
  const Icon = STAGE_ICON[stage];
  const body = (
    <>
      <span className="w-32 shrink-0 text-xs text-gray-500 sm:hidden dark:text-gray-400">
        {label}
      </span>
      <Icon
        aria-hidden
        className={cn(
          "h-4 w-4 shrink-0",
          stage === "done" && "text-green-600 dark:text-green-400",
          stage === "partial" && "text-amber-600 dark:text-amber-400",
          stage === "none" && "text-gray-300 dark:text-gray-600"
        )}
      />
      <span
        className={cn(
          "min-w-0 leading-tight",
          stage === "none"
            ? "text-gray-500 dark:text-gray-400"
            : "text-navy-900 dark:text-white"
        )}
      >
        {text}
      </span>
      {detail && (
        <>
          <AlertCircle
            aria-hidden
            className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
          />
          <span className="sr-only">{detail}</span>
        </>
      )}
    </>
  );
  const className =
    "flex min-h-11 min-w-0 items-center gap-2 rounded-lg text-sm sm:-mx-2 sm:min-h-9 sm:px-2";
  return href ? (
    <Link
      href={href}
      prefetch={false}
      title={detail}
      className={cn(className, "hover:bg-gray-50 dark:hover:bg-gray-800/50")}
    >
      {body}
    </Link>
  ) : (
    <span title={detail} className={className}>
      {body}
    </span>
  );
}
