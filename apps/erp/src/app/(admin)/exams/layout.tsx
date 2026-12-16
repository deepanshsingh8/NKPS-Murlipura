import { Suspense } from "react";
import { ExamScopeProvider } from "@/components/exams/ExamScope";
import { ExamTabs } from "@/components/exams/ExamTabs";

export default function ExamsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // ExamScopeProvider reads useSearchParams, which needs a boundary above it.
  return (
    <Suspense>
      <ExamScopeProvider>
        <ExamTabs />
        {children}
      </ExamScopeProvider>
    </Suspense>
  );
}
