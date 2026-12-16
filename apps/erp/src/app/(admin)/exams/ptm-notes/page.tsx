"use client";

import { PtmNotesWorkbench } from "@/components/PtmNotesWorkbench";
import { useExamScope } from "@/components/exams/ExamScope";

export default function AdminPtmNotesPage() {
  const { classId, setClassId } = useExamScope();
  return (
    <PtmNotesWorkbench
      scope="admin"
      classId={classId}
      onClassChange={setClassId}
    />
  );
}
