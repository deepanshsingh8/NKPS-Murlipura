"use client";

import { usePathname } from "next/navigation";
import {
  PickerSkeleton,
  PlainPageSkeleton,
  RosterSkeleton,
  TeacherHomeSkeleton,
  TeacherTimetableSkeleton,
} from "@/components/portal/skeletons";

const SKELETONS: Record<string, React.ReactNode> = {
  "/teacher": <TeacherHomeSkeleton />,
  "/teacher/attendance": <PickerSkeleton fields={2} />,
  "/teacher/class-tests": <PickerSkeleton fields={2} />,
  "/teacher/non-scholastic": <PickerSkeleton fields={3} />,
  "/teacher/results": <PickerSkeleton fields={3} />,
  "/teacher/students": <RosterSkeleton />,
  "/teacher/timetable": <TeacherTimetableSkeleton />,
};

// One file picking by path, not a loading.tsx per page: this boundary is
// always shown first, so a nested one would be a second skeleton after it.
export default function TeacherLoading() {
  return SKELETONS[usePathname()] ?? <PlainPageSkeleton />;
}
