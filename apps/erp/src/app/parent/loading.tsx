"use client";

import { usePathname } from "next/navigation";
import {
  AdmitCardsSkeleton,
  AttendanceSkeleton,
  FeesSkeleton,
  ParentHomeSkeleton,
  PlainPageSkeleton,
  PtmSkeleton,
  ResultsSkeleton,
  TimetableSkeleton,
  TransportSkeleton,
} from "@/components/portal/skeletons";

const SKELETONS: Record<string, React.ReactNode> = {
  "/parent": <ParentHomeSkeleton />,
  "/parent/admit-cards": <AdmitCardsSkeleton />,
  "/parent/attendance": <AttendanceSkeleton />,
  "/parent/fees": <FeesSkeleton />,
  "/parent/ptm": <PtmSkeleton />,
  "/parent/results": <ResultsSkeleton />,
  "/parent/timetable": <TimetableSkeleton />,
  "/parent/transport": <TransportSkeleton />,
};

// One file picking by path, not a loading.tsx per page: this boundary is
// always shown first, so a nested one would be a second skeleton after it.
export default function ParentLoading() {
  return SKELETONS[usePathname()] ?? <PlainPageSkeleton />;
}
