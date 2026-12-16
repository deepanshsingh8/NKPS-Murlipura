"use client";

import Link from "next/link";
import { useSession } from "@nkps/shared/components/providers/SessionProvider";
import { EXAM_SECTIONS } from "@/lib/exam-nav";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
} from "@/components/exams/ExamPageHeader";
import { ExamProgressBoard } from "@/components/exams/ExamProgressBoard";
import { useExamScope } from "@/components/exams/ExamScope";
import { useCanOpen } from "@/components/exams/useCanOpen";

/**
 * Where the exam stands, then every exam screen by the job it belongs to. The
 * jobs and their order come from lib/exam-nav.ts, the same list the sidebar and
 * the tab strip read, so the three can't tell different stories.
 */
export default function AdminExamsHubPage() {
  const { loading } = useSession();
  const { hrefWithScope } = useExamScope();
  const canOpen = useCanOpen();

  // An editor granted only some exam features sees only the jobs they can act
  // on, not headings with gaps under them.
  const sections = EXAM_SECTIONS.map((section) => ({
    ...section,
    tabs: section.tabs.filter((t) => canOpen(t.href)),
  })).filter((section) => section.tabs.length > 0);

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Exams"
        description="Pick an exam to see where every class stands. Click any cell to carry on from there."
      />

      {loading ? (
        <PickFirst>Loading…</PickFirst>
      ) : sections.length === 0 ? (
        <PickFirst>
          You don&apos;t have access to any exam features yet. Ask an admin to
          grant permissions.
        </PickFirst>
      ) : (
        <>
          <ExamScopeBar />
          <ExamProgressBoard />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sections.map(({ label, blurb, icon: Icon, tabs }) => (
              <section
                key={label}
                className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card"
              >
                <h2 className="flex items-center gap-2 font-heading text-base font-semibold text-navy-900 dark:text-white">
                  <Icon className="h-4 w-4 text-gold-500" />
                  {label}
                </h2>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {blurb}
                </p>
                <ul className="mt-2 -mx-2">
                  {tabs.map((tab) => (
                    <li key={tab.href}>
                      <Link
                        href={hrefWithScope(tab.href)}
                        prefetch={false}
                        className="block rounded-lg px-2 py-2 hover:bg-gray-50 dark:hover:bg-gray-800/50"
                      >
                        <span className="block text-sm font-medium text-navy-900 dark:text-white">
                          {tab.label}
                        </span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">
                          {tab.blurb}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
