"use client";

import { usePathname } from "next/navigation";
import { AttendanceReportSkeleton } from "@/components/portal/skeletons";

export default function AdminLoading() {
  if (usePathname() === "/attendance") return <AttendanceReportSkeleton />;

  return (
    <div className="space-y-6">
      <div className="h-8 w-48 rounded-lg bg-gray-200 dark:bg-muted animate-pulse" />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-gray-200 bg-white p-6 animate-pulse dark:border-border dark:bg-card"
          >
            <div className="mb-3 h-4 w-24 rounded bg-gray-200 dark:bg-muted" />
            <div className="h-8 w-16 rounded bg-gray-200 dark:bg-muted" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-gray-200 bg-white animate-pulse dark:border-border dark:bg-card" />
    </div>
  );
}
