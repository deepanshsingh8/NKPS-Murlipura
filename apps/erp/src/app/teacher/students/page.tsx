"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { useUrlState } from "@nkps/shared/lib/hooks/use-url-state";
import { Card, CardContent, CardHeader, CardTitle } from "@nkps/shared/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import {
  SortFilterHead,
  TableFilterSummary,
  useTableControls,
  type TableColumns,
} from "@nkps/shared/components/ui/data-table";
import { TableExportButton } from "@nkps/shared/components/ui/table-export-button";
import { Users } from "lucide-react";
import { PageHandoff } from "@/components/portal/PageHandoff";
import { RosterSkeleton, RowsSkeleton } from "@/components/portal/skeletons";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { SearchInput } from "@nkps/shared/components/ui/search-input";
import { ClassSelect } from "@/components/ClassSelect";

interface ClassOption {
  id: string;
  name: string;
  section: string;
  streams?: { name: string } | null;
}

interface StudentRow {
  roll_number: number | null;
  student: {
    full_name: string;
    email: string;
    phone: string | null;
  };
}

export default function TeacherStudentsPage() {
  const supabase = createClient();

  const [classes, setClasses] = useState<ClassOption[]>([]);
  // Filter state lives in the URL so back-navigation restores it (UX-1).
  const [selectedClassId, setSelectedClassId] = useUrlState("class_id");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useUrlState("q");

  useEffect(() => {
    async function fetchClasses() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      // Resolve teacher_id from profiles
      const { data: profileData } = await supabase
        .from("profiles")
        .select("teacher_id")
        .eq("id", user.id)
        .single();

      const teacherId = profileData?.teacher_id;
      if (!teacherId) return;

      // Get classes from class_subjects where teacher
      const { data: classSubjects } = await supabase
        .from("class_subjects")
        .select("class_id")
        .eq("teacher_id", teacherId);

      // Also get classes where class teacher
      const { data: classTeacher } = await supabase
        .from("classes")
        .select("id")
        .eq("class_teacher_id", teacherId);

      const allClassIds = [
        ...new Set([
          ...(classSubjects ?? []).map((cs) => cs.class_id),
          ...(classTeacher ?? []).map((c) => c.id),
        ]),
      ];

      if (allClassIds.length > 0) {
        const { data: classData } = await supabase
          .from("classes")
          .select("id, name, section, streams:stream_id(name)")
          .in("id", allClassIds)
          .order("name", { ascending: true });

        const classOptions = (classData ?? []) as unknown as ClassOption[];
        setClasses(classOptions);

        // Only auto-select the first class when the URL hasn't pinned one.
        if (classOptions.length > 0 && !selectedClassId) {
          setSelectedClassId(classOptions[0].id);
        }
      }

      setLoading(false);
    }

    fetchClasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchStudents = useCallback(async () => {
    if (!selectedClassId) return;
    setStudentsLoading(true);

    const { data } = await supabase
      .from("student_enrollments")
      .select(
        "roll_number, student:students(full_name, email, phone)"
      )
      .eq("class_id", selectedClassId)
      .order("roll_number", { ascending: true });

    setStudents((data ?? []) as unknown as StudentRow[]);
    setStudentsLoading(false);
  }, [supabase, selectedClassId]);

  useEffect(() => {
    if (selectedClassId) {
      fetchStudents();
    }
  }, [selectedClassId, fetchStudents]);

  const filteredStudents = students.filter((s) =>
    searchQuery
      ? s.student?.full_name
          ?.toLowerCase()
          .includes(searchQuery.toLowerCase())
      : true
  );

  // Header sort/filter accessors — mirror what the matching cell renders.
  const columns = useMemo<TableColumns<StudentRow>>(
    () => ({
      roll_number: {
        label: "Roll No.",
        value: (s) => s.roll_number,
        filter: "none",
      },
      name: {
        label: "Name",
        value: (s) => s.student?.full_name || null,
        filter: "text",
      },
      email: {
        label: "Email",
        value: (s) => s.student?.email || null,
        filter: "text",
      },
      phone: {
        label: "Phone",
        value: (s) => s.student?.phone || null,
        filter: "text",
      },
    }),
    []
  );

  const table = useTableControls({ rows: filteredStudents, columns });

  if (loading) return <PageHandoff loading skeleton={<RosterSkeleton />} />;

  const content = (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold text-navy-900 dark:text-white">
          Class Rosters
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          View students in your assigned classes.
        </p>
      </div>

      <Card className="bg-white dark:bg-card rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-navy-900 dark:text-white">
            <Users className="h-5 w-5 text-gold-500" />
            Students
          </CardTitle>
        </CardHeader>
        <CardContent>
          {classes.length === 0 ? (
            <p className="text-center py-12 text-gray-400 dark:text-gray-500 text-sm">
              No classes assigned to you yet.
            </p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
                <ClassSelect
                  classes={classes}
                  value={selectedClassId}
                  onValueChange={setSelectedClassId}
                  className="sm:w-56"
                />

                <SearchInput
                  className="sm:ml-auto"
                  placeholder="Search students…"
                  hint="Search by name…"
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                />
              </div>

              <SkeletonHandoff loading={studentsLoading} skeleton={<RowsSkeleton rows={8} />}>
                {filteredStudents.length === 0 ? (
                  <p className="text-center py-8 text-gray-400 dark:text-gray-500 text-sm">
                    No students found.
                  </p>
                ) : (
                  <>
                  <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                    <TableFilterSummary
                      ctl={table}
                      total={filteredStudents.length}
                      shown={table.rows.length}
                      className="mb-0 mr-auto"
              />
                    <TableExportButton
                      ctl={table}
                      filename="my-students"
                      title="My Students"
                      featureKey="students"
                    />
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <SortFilterHead ctl={table} col="roll_number" />
                        <SortFilterHead ctl={table} col="name" />
                        <SortFilterHead ctl={table} col="email" />
                        <SortFilterHead ctl={table} col="phone" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {table.rows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4} className="py-10 text-center text-gray-500 dark:text-gray-400">
                            No students match the column filters.
                          </TableCell>
                        </TableRow>
                      )}
                      {table.rows.map((s, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-medium">
                            {s.roll_number ?? "--"}
                          </TableCell>
                          <TableCell>{s.student?.full_name ?? "--"}</TableCell>
                          <TableCell className="text-gray-500 dark:text-gray-400">
                            {s.student?.email ?? "--"}
                          </TableCell>
                          <TableCell className="text-gray-500 dark:text-gray-400">
                            {s.student?.phone ?? "--"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </>
                )}
              </SkeletonHandoff>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );

  return <PageHandoff skeleton={<RosterSkeleton />}>{content}</PageHandoff>;
}
