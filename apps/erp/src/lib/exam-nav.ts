import {
  BarChart3,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  IdCard,
  Lock,
  MessageSquare,
  PencilLine,
  RefreshCw,
  Settings2,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

// The exam module's one map of itself.
//
// Eighteen screens, five jobs. The sidebar shows the jobs, the strip at the top
// of every exam screen shows the screens inside the current job, and the hub
// lists all of them. All three read this file, so they cannot disagree about
// what belongs where. Every screen keeps its own URL: permissions, bookmarks
// and the guide registry are all keyed on it.

export interface ExamTab {
  label: string;
  href: string;
  icon: LucideIcon;
  /** One line for the hub. */
  blurb: string;
  /** Which of the shared choices this screen reads (see ExamScopeProvider). */
  uses?: { class?: boolean; exam?: boolean };
  /**
   * The screen only makes sense for the running session. Its API lists
   * students by `status = 'active'`, so a finished year would come back
   * silently empty rather than as that year's class.
   */
  currentSessionOnly?: boolean;
}

export interface ExamSection {
  label: string;
  icon: LucideIcon;
  blurb: string;
  tabs: readonly ExamTab[];
}

const CLASS_AND_EXAM = { class: true, exam: true } as const;

export const EXAM_SECTIONS: readonly ExamSection[] = [
  {
    label: "Schedule & Admit Cards",
    icon: CalendarClock,
    blurb: "Before the exam",
    tabs: [
      { label: "Exam Timetable", href: "/exams/timetable", icon: CalendarClock, blurb: "Date, time and room for each paper", uses: CLASS_AND_EXAM },
      { label: "Admit Cards", href: "/exams/admit-cards", icon: IdCard, blurb: "Print cards for a class", uses: CLASS_AND_EXAM },
      { label: "Blank Marks List", href: "/exams/blank-marks-list", icon: FileText, blurb: "Roster with an empty marks column", uses: CLASS_AND_EXAM, currentSessionOnly: true },
    ],
  },
  {
    label: "Marks Entry",
    icon: ClipboardCheck,
    blurb: "Where marks go in",
    tabs: [
      { label: "Student Marks", href: "/exams/results/edit", icon: PencilLine, blurb: "Enter or correct one student's marks", uses: CLASS_AND_EXAM, currentSessionOnly: true },
      { label: "Non-Scholastic Grades", href: "/exams/non-scholastic-assessments", icon: Sparkles, blurb: "Discipline, arts, sports and the like", uses: CLASS_AND_EXAM, currentSessionOnly: true },
      { label: "Class Tests", href: "/exams/class-tests", icon: ClipboardList, blurb: "Unit tests, across all teachers", uses: { class: true } },
      { label: "Supplementary Exams", href: "/exams/supplementary", icon: RefreshCw, blurb: "Retest marks for narrow fails", uses: CLASS_AND_EXAM, currentSessionOnly: true },
    ],
  },
  {
    label: "Results & Publishing",
    icon: BarChart3,
    blurb: "What comes out at the end",
    tabs: [
      { label: "Results", href: "/exams/results", icon: BarChart3, blurb: "Averages, pass rate, top performers", uses: CLASS_AND_EXAM },
      { label: "White Sheet", href: "/exams/white-sheet", icon: FileText, blurb: "One exam, whole class", uses: CLASS_AND_EXAM, currentSessionOnly: true },
      { label: "Green Sheet", href: "/exams/green-sheet", icon: FileText, blurb: "The full year, whole class", uses: { class: true } },
      { label: "Publish & Finalize", href: "/exams/publish", icon: Lock, blurb: "Show parents, then freeze marksheets", uses: CLASS_AND_EXAM },
    ],
  },
  {
    label: "Parent Meetings",
    icon: MessageSquare,
    blurb: "Notes and handouts",
    tabs: [
      { label: "PTM Notes", href: "/exams/ptm-notes", icon: MessageSquare, blurb: "Attendance, remarks, action points", uses: { class: true }, currentSessionOnly: true },
      { label: "PTM Format", href: "/exams/ptm-format", icon: FileText, blurb: "The printed handout", uses: { class: true }, currentSessionOnly: true },
    ],
  },
  {
    // In the order they have to be filled in: results are graded against the
    // bands, and Result Master weighs the exam types.
    label: "Exam Setup",
    icon: Settings2,
    blurb: "Once a year, in this order",
    tabs: [
      { label: "Grade Master", href: "/exams/grade-master", icon: GraduationCap, blurb: "Percentage bands for each grade" },
      { label: "Exam Types", href: "/exams/types", icon: ClipboardList, blurb: "The year's exams and max marks" },
      { label: "Result Master", href: "/exams/result-master", icon: ClipboardCheck, blurb: "Pass rules and weightage per class", uses: { class: true } },
      { label: "Non-Scholastic Masters", href: "/exams/non-scholastic-masters", icon: Sparkles, blurb: "Co-scholastic areas and sub-skills" },
      { label: "Header / Footer", href: "/exams/header-footer", icon: FileText, blurb: "Branding and signatures on PDFs" },
    ],
  },
];

/**
 * The tab `pathname` is on, and the section it sits in. Longest match wins:
 * /exams/results/edit is inside /exams/results but is a different tab, in a
 * different section.
 */
export function findExamTab(
  pathname: string
): { section: ExamSection; tab: ExamTab } | null {
  let best: { section: ExamSection; tab: ExamTab } | null = null;
  for (const section of EXAM_SECTIONS) {
    for (const tab of section.tabs) {
      if (pathname !== tab.href && !pathname.startsWith(`${tab.href}/`)) continue;
      if (!best || tab.href.length > best.tab.href.length) best = { section, tab };
    }
  }
  return best;
}
