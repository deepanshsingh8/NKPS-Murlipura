"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { adminFetch } from "@nkps/shared/lib/admin-api";
import { Button } from "@nkps/shared/components/ui/button";
import { Badge } from "@nkps/shared/components/ui/badge";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { ArrowLeft, GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { AcademicHistoryTimeline } from "../_components/AcademicHistoryTimeline";
import type { StudentHistory } from "@/lib/student-history";

const BAR = "animate-pulse rounded bg-gray-200 dark:bg-muted";

function StudentRecordSkeleton() {
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <div className={`${BAR} h-9 w-9 sm:h-7`} />
        <div>
          <div className={`${BAR} h-8 w-56`} />
          <div className={`${BAR} mt-1 h-4 w-72 max-w-full`} />
        </div>
      </div>
      <div className="space-y-4">
        {[0, 1].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-4 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className={`${BAR} h-7 w-32`} />
                <div className={`${BAR} h-4 w-28`} />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[0, 1, 2, 3].map((s) => (
                  <div key={s} className={`${BAR} h-20`} />
                ))}
              </div>
              <div className={`${BAR} h-32`} />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

/**
 * Full student record: profile header plus the per-session academic history.
 *
 * A dedicated route rather than another tab inside the students-list dialog.
 * The list page is already the heaviest component in the app, and this view
 * needs deep links, the back button and print — none of which a dialog gives.
 * Authorisation comes free: featureKeyForPath matches by href prefix, so
 * /people/students/<id> inherits the `students` key.
 */
export default function StudentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const studentId = params?.id;

  const [history, setHistory] = useState<StudentHistory | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    try {
      const res = await adminFetch(`/api/students/${studentId}/history`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to load student history");
        setHistory(null);
        return;
      }
      setHistory(data as StudentHistory);
    } catch {
      toast.error("Failed to load student history");
      setHistory(null);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const renderRecord = () => {
    if (!history?.student) {
      return (
        <div className="text-center py-20">
          <p className="text-gray-500 dark:text-gray-400 mb-4">
            Student not found.
          </p>
          <Button variant="outline" onClick={() => router.push("/people/students")}>
            Back to students
          </Button>
        </div>
      );
    }

    const s = history.student;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/people/students")}
              aria-label="Back to students"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-heading text-2xl">{s.full_name}</h1>
                {s.is_alumni && (
                  <Badge variant="secondary">
                    <GraduationCap className="h-3 w-3 mr-1" />
                    Alumni{s.alumni_passing_year ? ` · ${s.alumni_passing_year}` : ""}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Admission No: {s.admission_no}
                {s.father_name ? ` · Father: ${s.father_name}` : ""}
              </p>
            </div>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {history.years.length} session
            {history.years.length === 1 ? "" : "s"} on record
          </p>
        </div>

        <AcademicHistoryTimeline years={history.years} gaps={history.gaps} />
      </div>
    );
  };

  return (
    <SkeletonHandoff loading={loading} skeleton={<StudentRecordSkeleton />}>
      {renderRecord}
    </SkeletonHandoff>
  );
}
