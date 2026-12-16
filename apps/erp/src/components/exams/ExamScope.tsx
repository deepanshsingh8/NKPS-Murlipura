"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@nkps/shared/lib/supabase/client";
import {
  useAcademicSession,
  type AcademicSessionState,
} from "@nkps/shared/lib/hooks/use-academic-session";
import type { Class, ExamType } from "@nkps/shared/types";
import { findExamTab, type ExamTab } from "@/lib/exam-nav";
import { ActionDialog, type ActionRequest } from "./ActionDialog";

// The class and exam an admin is working on, shared by every exam screen.
//
// Eleven screens each loaded the year's classes and exams and kept their own
// pair of dropdowns, and most forgot the choice on the way out — so taking one
// class through one exam meant picking the same two things on every screen.
// This sits in the exams layout, which survives client-side navigation, so the
// lists load once and the choice follows you from tab to tab.
//
// It is also mirrored into the URL under the same keys the screens always used
// (class_id, exam_type_id, session), so reload, back and shared links work.

export interface ExamScope {
  session: AcademicSessionState;
  /** The session this screen is showing — the running one on screens that are
   *  locked to it, whatever the picker says elsewhere. */
  yearId: string | null;
  classes: Class[];
  examTypes: ExamType[];
  /** True until the lists for `yearId` have arrived. */
  loading: boolean;
  /** "" until chosen. Always an id that exists in the list beside it, so a
   *  screen can never act on a class from a session it is not showing. */
  classId: string;
  examTypeId: string;
  setClassId: (id: string) => void;
  setExamTypeId: (id: string) => void;
  selectedClass: Class | null;
  selectedExam: ExamType | null;
  tab: ExamTab | null;
  /** `href` carrying the current choice, so opening it in a new browser tab
   *  lands on the same class and exam. */
  hrefWithScope: (
    href: string,
    override?: { classId?: string; examTypeId?: string }
  ) => string;
  /** Runs `action` now, or after the user agrees to lose what they typed. */
  leaveSafely: (action: () => void) => void;
  setUnsaved: (unsaved: boolean) => void;
}

const ExamScopeContext = createContext<ExamScope | null>(null);

interface YearLists {
  classes: Class[];
  examTypes: ExamType[];
}

const EMPTY: YearLists = { classes: [], examTypes: [] };

export function ExamScopeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const academicSession = useAcademicSession();

  // The shared pickers sit right above half-filled marks grids, and changing
  // one throws the grid away. Ask first.
  const unsavedRef = useRef(false);
  const [question, setQuestion] = useState<ActionRequest | null>(null);
  const setUnsaved = useCallback((unsaved: boolean) => {
    unsavedRef.current = unsaved;
  }, []);
  const leaveSafely = useCallback((action: () => void) => {
    if (!unsavedRef.current) {
      action();
      return;
    }
    setQuestion({
      title: "Leave without saving?",
      description:
        "You have changes on this screen that haven't been saved. If you continue they will be lost.",
      confirmLabel: "Discard changes",
      destructive: true,
      // The flag is the screen's to lower, once the typed work is really gone.
      // Lowering it here would leave a screen that kept its boxes unguarded.
      run: action,
    });
  }, []);

  // Every way off the screen that goes through a link: tabs, sidebar, links in
  // the text. Caught on the window, ahead of React, because the sidebar lives
  // outside this provider and can't ask it.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!unsavedRef.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin) return; // beforeunload asks
      if (url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      leaveSafely(() => router.push(url.pathname + url.search + url.hash));
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (unsavedRef.current) e.preventDefault();
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [leaveSafely, router]);

  const { setSessionId } = academicSession;
  const session = useMemo<AcademicSessionState>(
    () => ({
      ...academicSession,
      setSessionId: (id) => leaveSafely(() => setSessionId(id)),
    }),
    [academicSession, leaveSafely, setSessionId]
  );

  const tab = findExamTab(pathname)?.tab ?? null;
  const yearId = tab?.currentSessionOnly
    ? academicSession.currentSessionId
    : academicSession.sessionId;

  const [rawClassId, setRawClassId] = useState("");
  const [rawExamTypeId, setRawExamTypeId] = useState("");

  // Arriving on a screen with ids in the URL (a deep link, the back button)
  // adopts them; arriving without keeps what was already chosen. Done while
  // rendering, not in an effect: an effect would let the screen fetch the
  // previous class first and then race that answer against the right one.
  const [adoptedPath, setAdoptedPath] = useState<string | null>(null);
  if (adoptedPath !== pathname) {
    setAdoptedPath(pathname);
    const urlClass = searchParams.get("class_id");
    const urlExam = searchParams.get("exam_type_id");
    if (urlClass) setRawClassId(urlClass);
    if (urlExam) setRawExamTypeId(urlExam);
  }

  const setClassId = useCallback(
    (id: string) => leaveSafely(() => setRawClassId(id)),
    [leaveSafely]
  );
  // Student Marks shows every exam at once and the picker only opens one, so
  // nothing typed there is lost by changing it.
  const examChangeKeepsWork = pathname === "/exams/results/edit";
  const setExamTypeId = useCallback(
    (id: string) =>
      examChangeKeepsWork
        ? setRawExamTypeId(id)
        : leaveSafely(() => setRawExamTypeId(id)),
    [leaveSafely, examChangeKeepsWork]
  );

  // Result Master used to call its session `academic_year_id`; honour links
  // saved from back then.
  const legacyYear = searchParams.get("academic_year_id");
  useEffect(() => {
    if (!legacyYear) return;
    setSessionId(legacyYear);
    const params = new URLSearchParams(window.location.search);
    params.delete("academic_year_id");
    const qs = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`
    );
  }, [legacyYear, setSessionId]);

  const usesClass = tab?.uses?.class ?? false;
  const usesExam = tab ? (tab.uses?.exam ?? false) : pathname === "/exams";
  const needsLists = usesClass || usesExam;

  const [listsByYear, setListsByYear] = useState<Record<string, YearLists>>({});

  // Re-read on every move between screens, behind the cached copy: an exam
  // added under Exam Setup has to be in the picker on the next tab.
  useEffect(() => {
    if (!yearId || !needsLists) return;
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase
        .from("classes")
        .select("*, streams:stream_id(name)")
        .eq("academic_year_id", yearId)
        .order("sort_order", { ascending: true }),
      supabase
        .from("exam_types")
        .select("*")
        .eq("academic_year_id", yearId)
        .order("sort_order", { ascending: true }),
    ]).then(([classesRes, examsRes]) => {
      if (cancelled) return;
      if (classesRes.error || examsRes.error) {
        toast.error("Couldn't load the classes and exams. Reload to try again.");
      }
      setListsByYear((prev) => ({
        ...prev,
        [yearId]: {
          classes: classesRes.error
            ? (prev[yearId]?.classes ?? [])
            : (classesRes.data as unknown as Class[]),
          examTypes: examsRes.error
            ? (prev[yearId]?.examTypes ?? [])
            : (examsRes.data as unknown as ExamType[]),
        },
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [yearId, needsLists, pathname]);

  const lists = yearId ? listsByYear[yearId] : undefined;
  const loading = academicSession.loading || (!!yearId && !lists);
  const { classes, examTypes } = lists ?? EMPTY;

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === rawClassId) ?? null,
    [classes, rawClassId]
  );
  const selectedExam = useMemo(
    () => examTypes.find((e) => e.id === rawExamTypeId) ?? null,
    [examTypes, rawExamTypeId]
  );
  const classId = selectedClass?.id ?? "";
  const examTypeId = selectedExam?.id ?? "";

  const sessionParam =
    !academicSession.isCurrentSession && academicSession.sessionId
      ? academicSession.sessionId
      : "";

  // Mirror the choice into the address bar. Same silent replaceState as
  // useUrlState, for the same reason: this is not a navigation.
  useEffect(() => {
    if (loading || !needsLists) return;
    const params = new URLSearchParams(window.location.search);
    const put = (key: string, value: string) =>
      value ? params.set(key, value) : params.delete(key);
    if (usesClass) put("class_id", classId);
    if (usesExam) put("exam_type_id", examTypeId);
    put("session", tab?.currentSessionOnly ? "" : sessionParam);
    const qs = params.toString();
    const next = qs ? `?${qs}` : "";
    if (next === window.location.search) return;
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${next}`
    );
  }, [
    loading,
    pathname,
    needsLists,
    usesClass,
    usesExam,
    classId,
    examTypeId,
    sessionParam,
    tab?.currentSessionOnly,
  ]);

  const hrefWithScope = useCallback<ExamScope["hrefWithScope"]>(
    (href, override) => {
      const target = findExamTab(href)?.tab;
      const params = new URLSearchParams();
      const c = override?.classId ?? classId;
      const e = override?.examTypeId ?? examTypeId;
      if (target?.uses?.class && c) params.set("class_id", c);
      if (target?.uses?.exam && e) params.set("exam_type_id", e);
      if (!target?.currentSessionOnly && sessionParam) {
        params.set("session", sessionParam);
      }
      const qs = params.toString();
      return qs ? `${href}?${qs}` : href;
    },
    [classId, examTypeId, sessionParam]
  );

  const value = useMemo<ExamScope>(
    () => ({
      session,
      yearId,
      classes,
      examTypes,
      loading,
      classId,
      examTypeId,
      setClassId,
      setExamTypeId,
      selectedClass,
      selectedExam,
      tab,
      hrefWithScope,
      leaveSafely,
      setUnsaved,
    }),
    [
      session,
      yearId,
      classes,
      examTypes,
      loading,
      classId,
      examTypeId,
      setClassId,
      setExamTypeId,
      selectedClass,
      selectedExam,
      tab,
      hrefWithScope,
      leaveSafely,
      setUnsaved,
    ]
  );

  return (
    <ExamScopeContext.Provider value={value}>
      {children}
      <ActionDialog request={question} onChange={setQuestion} />
    </ExamScopeContext.Provider>
  );
}

export function useExamScope(): ExamScope {
  const scope = useContext(ExamScopeContext);
  if (!scope) {
    throw new Error("useExamScope must be used inside the /exams layout");
  }
  return scope;
}

/**
 * Declare that the screen holds typed-in work that isn't saved yet. Outside the
 * exams layout (the teacher area shares the PTM workbench) it does nothing.
 */
export function useUnsavedChanges(unsaved: boolean) {
  const setUnsaved = useContext(ExamScopeContext)?.setUnsaved;
  useEffect(() => {
    setUnsaved?.(unsaved);
    return () => setUnsaved?.(false);
  }, [unsaved, setUnsaved]);
}

/** `leaveSafely` for a component that also runs outside the exams layout, where
 *  it simply goes ahead. */
export function useLeaveSafely(): (action: () => void) => void {
  return useContext(ExamScopeContext)?.leaveSafely ?? runNow;
}

function runNow(action: () => void) {
  action();
}
