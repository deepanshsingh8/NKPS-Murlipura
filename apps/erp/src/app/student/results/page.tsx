"use client";

import { useEffect, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@nkps/shared/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@nkps/shared/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import { Badge } from "@nkps/shared/components/ui/badge";
import { toast } from "sonner";
import { saveResponse } from "@nkps/shared/lib/table-export";
import { Download, BarChart3, AlertTriangle } from "lucide-react";
import { NativeSelect } from "@nkps/shared/components/ui/native-select";
import { gradeChip } from "@/lib/grades";
import {
  ClassTestsCard,
  ExamRemark,
  NonScholasticTable,
  type NonScholasticGroup,
} from "@/components/results/ResultExtras";
import { PageHandoff } from "@/components/portal/PageHandoff";
import { ResultsSkeleton } from "@/components/portal/skeletons";
import { ProgressButton } from "@nkps/shared/components/ui/progress-button";

interface SubjectResult {
  subject_id: string;
  subject_name: string;
  subject_code: string | null;
  marks_obtained: number;
  max_marks: number;
  grade: string | null;
}

interface ExamGroup {
  exam_type_id: string;
  exam_type_name: string;
  sort_order: number;
  subjects: SubjectResult[];
  total_obtained: number;
  total_max: number;
  percentage: number;
  overall_grade: string;
  remark: string | null;
  non_scholastic?: NonScholasticGroup[];
}


export default function StudentResultsPage() {
  const [exams, setExams] = useState<ExamGroup[]>([]);
  const [studentId, setStudentId] = useState<string>("");
  const [selectedExam, setSelectedExam] = useState<string>("");
  // Past sessions. Empty selection = the current session, i.e. how this page
  // behaved before multi-year results were reachable.
  const [availableYears, setAvailableYears] = useState<
    { id: string; name: string; is_current: boolean }[]
  >([]);
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [studentName, setStudentName] = useState("");
  const [className, setClassName] = useState("");
  const [rollNumber, setRollNumber] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [dues, setDues] = useState<{ total: number; hasOutstanding: boolean } | null>(null);

  useEffect(() => {
    async function fetchResults() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) return;

      // Resolve linked student record ID
      const { data: profile } = await supabase
        .from("profiles")
        .select("student_id")
        .eq("id", user.id)
        .single();

      const sid = profile?.student_id;
      if (!sid) {
        setLoading(false);
        return;
      }
      setStudentId(sid);

      // Fee-dues gate: outstanding dues lock the result download.
      fetch(`/api/students/dues?student_id=${sid}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setDues(d))
        .catch(() => {});

      // Fetch report card via API using the students table ID
      const res = await fetch(
        `/api/results/report-card?student_id=${sid}` +
          (selectedYear ? `&academic_year_id=${selectedYear}` : "")
      );

      if (!res.ok) {
        setLoading(false);
        return;
      }

      const data = await res.json();

      setStudentName(data.student?.name ?? "");
      setClassName(
        data.student?.class
          ? `${data.student.class.name} - ${data.student.class.section}`
          : ""
      );
      setRollNumber(data.student?.roll_number ?? null);
      setAvailableYears(data.available_years ?? []);
      setExams(data.exams ?? []);
      if (data.exams?.[0]?.exam_type_id) {
        setSelectedExam(data.exams[0].exam_type_id);
      }
      setLoading(false);
    }

    fetchResults();
  }, [selectedYear]);

  async function handleDownload() {
    if (!studentId || !selectedExam) {
      toast.error("Select an exam to download its report card");
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch(
        `/api/results/report-card/pdf?student_id=${studentId}&exam_type_id=${selectedExam}`
      );
      const failure = await saveResponse(
        res,
        "report-card.pdf",
        "Failed to download report card"
      );
      if (failure) toast.error(failure);
    } catch (err) {
      console.error("Report card download error:", err);
      toast.error("Failed to download report card");
    } finally {
      setDownloading(false);
    }
  }

  if (loading) return <PageHandoff loading skeleton={<ResultsSkeleton />} />;

  const content = (
    <div className="space-y-6">
      <div className="erp-page-bar sm:items-start">
        <div>
          <h1 className="font-heading text-2xl font-bold text-navy-900 dark:text-white">
            My Results
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            {studentName && `${studentName}`}
            {className && ` | ${className}`}
            {rollNumber !== null && ` | Roll No: ${rollNumber}`}
          </p>
        </div>
        <ProgressButton
          variant="outline"
          className="border-navy-900 dark:border-white text-navy-900 dark:text-white hover:bg-navy-900/5 dark:hover:bg-white/5"
          onClick={handleDownload}
          pending={downloading}
          pendingLabel="Preparing…"
          disabled={
            !selectedExam || exams.length === 0 || Boolean(dues?.hasOutstanding)
          }
        >
          <Download className="h-4 w-4 mr-2" />
          {dues?.hasOutstanding ? "Locked — dues pending" : "Download Report Card"}
        </ProgressButton>
      </div>

      {dues?.hasOutstanding && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 px-4 py-3">
          <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              Result download locked
            </p>
            <p className="text-sm text-red-600 dark:text-red-400 mt-0.5">
              Clear your outstanding fee dues of ₹{dues.total.toLocaleString("en-IN")} to
              download your report card. Your results remain visible below.
            </p>
          </div>
        </div>
      )}

      {availableYears.length > 1 && (
        <div className="flex items-center gap-2">
          <label
            htmlFor="session-picker"
            className="text-sm text-gray-500 dark:text-gray-400"
          >
            Session
          </label>
          <NativeSelect
            id="session-picker"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
          >
            {availableYears.map((y) => (
              <option key={y.id} value={y.is_current ? "" : y.id}>
                {y.name}
                {y.is_current ? " (current)" : ""}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {exams.length === 0 ? (
        <Card className="bg-white dark:bg-card rounded-2xl">
          <CardContent className="flex items-center justify-center py-16">
            <div className="text-center text-gray-400 dark:text-gray-500">
              <BarChart3 className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p className="text-sm">No results available yet</p>
              <p className="text-xs text-gray-300 dark:text-gray-500 mt-1">
                Results will appear here once published
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Tabs value={selectedExam} onValueChange={setSelectedExam}>
          <TabsList variant="line" className="mb-4">
            {exams.map((exam) => (
              <TabsTrigger key={exam.exam_type_id} value={exam.exam_type_id}>
                {exam.exam_type_name}
              </TabsTrigger>
            ))}
          </TabsList>

          {exams.map((exam) => (
            <TabsContent key={exam.exam_type_id} value={exam.exam_type_id}>
              <Card className="bg-white dark:bg-card rounded-2xl">
                <CardHeader>
                  <CardTitle className="text-navy-900 dark:text-white flex items-center justify-between">
                    <span>{exam.exam_type_name}</span>
                    {exam.subjects.length > 0 && (
                      <div className="flex items-center gap-3">
                        <Badge
                          className={`text-sm px-3 py-1 ${gradeChip(exam.overall_grade)}`}
                        >
                          {exam.overall_grade}
                        </Badge>
                        <span className="text-sm font-normal text-gray-500 dark:text-gray-400">
                          {exam.percentage}%
                        </span>
                      </div>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {/* An exam can carry only non-scholastic grades; no marks table then. */}
                  {exam.subjects.length > 0 && (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Subject</TableHead>
                          <TableHead className="text-center">
                            Marks Obtained
                          </TableHead>
                          <TableHead className="text-center">
                            Max Marks
                          </TableHead>
                          <TableHead className="text-center">
                            Percentage
                          </TableHead>
                          <TableHead className="text-center">Grade</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {exam.subjects.map((sub) => {
                          const pct =
                            sub.max_marks > 0
                              ? Math.round(
                                  (sub.marks_obtained / sub.max_marks) * 100
                                )
                              : 0;
                          return (
                            <TableRow key={sub.subject_id}>
                              <TableCell className="font-medium">
                                {sub.subject_name}
                                {sub.subject_code && (
                                  <span className="text-gray-400 dark:text-gray-500 text-xs ml-1">
                                    ({sub.subject_code})
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-center">
                                {sub.marks_obtained}
                              </TableCell>
                              <TableCell className="text-center">
                                {sub.max_marks}
                              </TableCell>
                              <TableCell className="text-center">
                                {pct}%
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge
                                  className={`text-xs ${gradeChip(sub.grade ?? "")}`}
                                >
                                  {sub.grade ?? "--"}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}

                        {/* Summary Row */}
                        <TableRow className="bg-gray-50 dark:bg-muted font-semibold">
                          <TableCell>Total</TableCell>
                          <TableCell className="text-center">
                            {exam.total_obtained}
                          </TableCell>
                          <TableCell className="text-center">
                            {exam.total_max}
                          </TableCell>
                          <TableCell className="text-center">
                            {exam.percentage}%
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge
                              className={`text-xs ${gradeChip(exam.overall_grade)}`}
                            >
                              {exam.overall_grade}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                  )}

                  <NonScholasticTable groups={exam.non_scholastic} />
                  <ExamRemark remark={exam.remark} />
                </CardContent>
              </Card>
            </TabsContent>
          ))}
        </Tabs>
      )}

      {studentId && <ClassTestsCard studentId={studentId} />}
    </div>
  );

  return <PageHandoff skeleton={<ResultsSkeleton />}>{content}</PageHandoff>;
}
