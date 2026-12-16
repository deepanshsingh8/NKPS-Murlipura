"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { AcademicSessionPicker } from "@nkps/shared/components/AcademicSessionPicker";
import { Button } from "@nkps/shared/components/ui/button";
import { Label } from "@nkps/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nkps/shared/components/ui/select";
import { examAppliesToClass, examLevelLabel } from "@/lib/exam-level";
import type { ExamType } from "@nkps/shared/types";
import { useExamScope } from "./ExamScope";
import { ClassSelect } from "@/components/ClassSelect";

const ANY = "__any__";

/** A screen's title, with its main actions on the right. */
export function ExamPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-heading text-2xl font-bold text-navy-900 dark:text-white">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500 dark:text-gray-400">
          {description}
        </p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

/**
 * The shared picker bar. Which pickers appear comes from the screen's entry in
 * lib/exam-nav.ts; anything only this screen needs (a subject, a retest date)
 * goes in as children, each wrapped in <ScopeField>.
 */
export function ExamScopeBar({
  children,
  anyClassLabel,
  anyExamLabel,
}: {
  children?: React.ReactNode;
  /** Set when leaving the class unpicked is a real choice, e.g. "All classes". */
  anyClassLabel?: string;
  anyExamLabel?: string;
}) {
  const { tab, session } = useExamScope();

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-3 sm:flex-row sm:flex-wrap sm:items-end sm:p-4 dark:border-border dark:bg-card">
      {tab?.uses?.class && <ClassPicker anyLabel={anyClassLabel} />}
      {/* The hub has no tab of its own; its board is about one exam. */}
      {(tab ? tab.uses?.exam : true) && <ExamPicker anyLabel={anyExamLabel} />}
      {children}
      {tab?.currentSessionOnly ? (
        !session.isCurrentSession &&
        !session.loading && (
          <p className="text-xs text-amber-700 sm:ml-auto sm:self-center dark:text-amber-400">
            This screen always shows the current session.
          </p>
        )
      ) : (
        <AcademicSessionPicker state={session} className="sm:ml-auto" />
      )}
    </div>
  );
}

/** One labelled control in the picker bar. */
export function ScopeField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1 sm:w-56 [&_[data-slot=select-trigger]]:w-full">
      <Label className="text-xs text-gray-500 dark:text-gray-400">{label}</Label>
      {children}
    </div>
  );
}

function ClassPicker({ anyLabel }: { anyLabel?: string }) {
  const { classes, classId, setClassId, loading } = useExamScope();
  const index = classes.findIndex((c) => c.id === classId);

  return (
    <div className="flex items-end gap-1">
      <div className="min-w-0 flex-1">
        <ScopeField label="Class">
          <ClassSelect
            classes={classes}
            allLabel={anyLabel}
            value={classId}
            onValueChange={setClassId}
            disabled={loading}
            placeholder={loading ? "Loading…" : "Select class"}
          />
        </ScopeField>
      </div>
      {/* The same job is done class after class. */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Previous class"
        disabled={index <= 0}
        onClick={() => setClassId(classes[index - 1].id)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Next class"
        disabled={index === -1 || index === classes.length - 1}
        onClick={() => setClassId(classes[index + 1].id)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

function ExamPicker({ anyLabel }: { anyLabel?: string }) {
  const { examTypes, examTypeId, setExamTypeId, selectedClass, loading } =
    useExamScope();

  // A school runs a "Half Yearly" at every level, so the raw list holds several
  // exams with one name. The ones this class sits come first, and any name that
  // would still be ambiguous says which classes it is for.
  const sits = (e: ExamType) =>
    !selectedClass || examAppliesToClass(e.class_level, selectedClass.name);
  const ordered = [
    ...examTypes.filter(sits),
    ...examTypes.filter((e) => !sits(e)),
  ];
  const label = (e: ExamType) => {
    const ambiguous =
      !sits(e) || ordered.some((o) => o !== e && o.name === e.name && sits(o));
    return ambiguous ? `${e.name} (${examLevelLabel(e.class_level)})` : e.name;
  };

  return (
    <ScopeField label="Exam">
      <Select
        value={examTypeId || (anyLabel ? ANY : "")}
        onValueChange={(v) => v && setExamTypeId(v === ANY ? "" : v)}
        disabled={loading}
      >
        <SelectTrigger aria-label="Exam">
          <SelectValue placeholder={loading ? "Loading…" : "Select exam"} />
        </SelectTrigger>
        <SelectContent>
          {anyLabel && (
            <SelectItem value={ANY} label={anyLabel}>
              {anyLabel}
            </SelectItem>
          )}
          {ordered.map((e) => (
            <SelectItem key={e.id} value={e.id} label={label(e)}>
              {label(e)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </ScopeField>
  );
}

/** What a screen shows until its pickers are set. */
export function PickFirst({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
      {children}
    </div>
  );
}
