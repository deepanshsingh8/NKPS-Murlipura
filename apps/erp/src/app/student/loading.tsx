"use client";

import { usePathname } from "next/navigation";
import {
  AdmitCardsSkeleton,
  AttendanceSkeleton,
  FeesSkeleton,
  PlainPageSkeleton,
  ResultsSkeleton,
  StudentHomeSkeleton,
  TimetableSkeleton,
} from "@/components/portal/skeletons";

const SKELETONS: Record<string, React.ReactNode> = {
  "/student": <StudentHomeSkeleton />,
  "/student/admit-cards": <AdmitCardsSkeleton />,
  "/student/attendance": <AttendanceSkeleton />,
  "/student/fees": <FeesSkeleton />,
  "/student/results": <ResultsSkeleton />,
  "/student/timetable": <TimetableSkeleton />,
};

// One file picking by path, not a loading.tsx per page: this boundary is
// always shown first, so a nested one would be a second skeleton after it.
export default function StudentLoading() {
  return SKELETONS[usePathname()] ?? <PlainPageSkeleton />;
}
