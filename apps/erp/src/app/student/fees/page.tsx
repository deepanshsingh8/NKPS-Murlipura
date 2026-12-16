"use client";

import { useEffect, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { todayISO } from "@nkps/shared/lib/date";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@nkps/shared/components/ui/card";
import { Badge } from "@nkps/shared/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nkps/shared/components/ui/table";
import { CreditCard, CheckCircle, AlertCircle } from "lucide-react";
import {
  computeDuesBreakdown,
  resolveBillingCutoff,
  resolveEffectiveFeeLines,
  resolveStudentType,
  formatFeeMonth,
  isDiscountPayment,
  paymentDisplayAmount,
  sessionMonths,
} from "@/lib/fees";
import { loadTransportPeriods } from "@/lib/transport-history";
import type { StopFeeLookup } from "@/lib/fees";
import { ReceiptDownloadButton } from "@/components/ReceiptDownloadButton";
import type {
  FeeStructure,
  FeePayment,
  BusStop,
  TransportDirection,
  EffectiveFeeLine,
} from "@nkps/shared/types";
import { PageHandoff } from "@/components/portal/PageHandoff";
import { FeesSkeleton } from "@/components/portal/skeletons";

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);


export default function StudentFeesPage() {
  const [loading, setLoading] = useState(true);
  const [feeLines, setFeeLines] = useState<EffectiveFeeLine[]>([]);
  // A failed fee read must not pass for "you owe less". RLS filtering returns
  // an empty set with no error and is indistinguishable from a genuine nil,
  // but an actual transport error is catchable — so catch it and say so rather
  // than rendering a confidently smaller balance. lib/student-dues.ts takes
  // the same position for the download gate.
  const [feeLoadError, setFeeLoadError] = useState<string | null>(null);
  // Null while on the roll; the leaving date once the student has left, which
  // is where their fee schedule stops. See resolveBillingCutoff().
  const [billingCutoff, setBillingCutoff] = useState<string | null>(null);
  // The year's start anchors recurring fees that carry no due date of their
  // own (transport stop fees, legacy monthly/quarterly rows).
  const [academicYear, setAcademicYear] = useState<{
    start_date: string | null;
  } | null>(null);
  const [payments, setPayments] = useState<
    (FeePayment & {
      fee_structure?: FeeStructure;
      bus_stop?: Pick<BusStop, "name"> | null;
    })[]
  >([]);

  useEffect(() => {
    async function fetchData() {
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

      const studentId = profile?.student_id;
      if (!studentId) {
        setLoading(false);
        return;
      }

      // Fetch enrollment to determine class + stream + transport opt-in.
      const { data: enrollment } = await supabase
        .from("student_enrollments")
        .select(
          "id, class_id, stream_id, academic_year_id, has_transport, bus_stop_id, transport_direction, transport_fee_override, status, exit_date, status_changed_at, classes(name)"
        )
        .eq("student_id", studentId)
        .order("enrollment_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      const className =
        (enrollment?.classes as unknown as { name: string } | null)?.name ?? "";
      const streamId = (enrollment?.stream_id as string | null) ?? null;
      const hasTransport = Boolean(enrollment?.has_transport);
      const busStopId = (enrollment?.bus_stop_id as string | null) ?? null;
      const direction =
        (enrollment?.transport_direction as TransportDirection | null) ?? "both";
      const feeOverride =
        (enrollment?.transport_fee_override as number | null) ?? null;
      const academicYearId =
        (enrollment?.academic_year_id as string | null) ?? null;
      setBillingCutoff(resolveBillingCutoff(enrollment));

      // A schedule row can be restricted to newly-admitted or returning
      // students (the admission fee bills only this year's intake), so the
      // student's own admission date and the year's span decide which rows
      // they actually owe.
      const [{ data: studentRow }, { data: yearRow }] = await Promise.all([
        supabase
          .from("students")
          .select("admission_date")
          .eq("id", studentId)
          .maybeSingle(),
        academicYearId
          ? supabase
              .from("academic_years")
              .select("start_date, end_date")
              .eq("id", academicYearId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const year =
        (yearRow as {
          start_date: string | null;
          end_date: string | null;
        } | null) ?? null;
      setAcademicYear(year);
      const studentType = resolveStudentType(
        (studentRow?.admission_date as string | null) ?? null,
        year
      );

      // Fetch fee structures for student's class + per-stop fees for the year,
      // then resolve unified fee lines (academic + the assigned stop's fee).
      if (className) {
        // Scope structures to the enrollment's academic year and active rows
        // only — avoids stacking multiple years of a reused class name and
        // excludes the amount=0 "Historical" buckets from bulk import.
        let structuresQuery = supabase
          .from("fee_structures")
          .select("*")
          .eq("class_name", className)
          .eq("is_active", true);
        if (academicYearId) {
          structuresQuery = structuresQuery.eq("academic_year_id", academicYearId);
        }
        const [
          { data: structuresData, error: structuresError },
          { data: stopFeesData, error: stopFeesError },
        ] = await Promise.all([
          structuresQuery,
          academicYearId
            ? supabase
                .from("bus_stop_fees")
                .select("bus_stop_id, amount, frequency, is_active, bus_stops(name)")
                .eq("academic_year_id", academicYearId)
            : Promise.resolve({ data: [], error: null }),
        ]);
        // Name which half failed: a missing transport line and a missing
        // academic line are different amounts of wrong.
        setFeeLoadError(
          structuresError
            ? "Couldn't load the fee structure for your class, so the figures below are incomplete. Please refresh, or contact the school office."
            : stopFeesError
              ? "Couldn't load transport fees, so any bus fee is missing from the figures below. Please refresh, or contact the school office."
              : null
        );
        const stopFees: StopFeeLookup[] = (
          (stopFeesData as
            | {
                bus_stop_id: string;
                amount: number | string;
                frequency: string;
                is_active: boolean;
                bus_stops?: { name: string } | null;
              }[]
            | null) ?? []
        ).map((row) => ({
          bus_stop_id: row.bus_stop_id,
          stop_name: row.bus_stops?.name ?? "",
          amount: row.amount,
          frequency: row.frequency,
          is_active: row.is_active,
        }));
        // The transport history (migration 140): each month's bus fee at the
        // stop actually used, and the months ridden after leaving the bus —
        // the same figures the school office sees.
        const enrollmentId = (enrollment?.id as string | undefined) ?? null;
        const periods = enrollmentId
          ? (await loadTransportPeriods(supabase, { enrollmentIds: [enrollmentId] })).get(
              enrollmentId
            ) ?? []
          : [];
        const resolved = resolveEffectiveFeeLines({
          structures: (structuresData as FeeStructure[]) ?? [],
          studentStreamId: streamId,
          studentType,
          hasTransport,
          busStopId,
          direction,
          feeOverride,
          stopFees,
          transportPeriods: periods,
          sessionMonthList:
            year?.start_date && year?.end_date
              ? sessionMonths(year.start_date, year.end_date)
              : [],
          admissionDate: (studentRow?.admission_date as string | null) ?? null,
        });
        setFeeLines(resolved);
      }

      // Fetch payments — also pull the stop name so the history table can
      // show "Transport — Main Gate" instead of falling back to "--".
      // Scope to the current academic year so prior-year receipts aren't
      // subtracted from this year's fees (fee structures are year-scoped).
      let paymentsQuery = supabase
        .from("fee_payments")
        .select(
          "*, fee_structure:fee_structures(*), bus_stop:bus_stops(name)"
        )
        .eq("student_id", studentId);
      if (academicYearId) {
        paymentsQuery = paymentsQuery.eq("academic_year_id", academicYearId);
      }
      const { data: paymentData } = await paymentsQuery.order(
        "payment_date",
        { ascending: false }
      );

      setPayments(
        (paymentData as (FeePayment & {
          fee_structure?: FeeStructure;
          bus_stop?: Pick<BusStop, "name"> | null;
        })[]) ?? []
      );
      setLoading(false);
    }

    fetchData();
  }, []);

  if (loading) return <PageHandoff loading skeleton={<FeesSkeleton />} />;

  // Two different questions, so two different totals:
  //   totalFees      — the whole year's obligation (annualized).
  //   billedToDate   — the slice of it that has actually fallen due.
  // "Pending" is measured against the second, because a January instalment
  // isn't an arrear in August.
  //
  // This delegates to computeDuesBreakdown — the same function the office's
  // dues register runs (AdminFeesContent) — so the number shown here is the
  // number the school will quote. This page used to do the arithmetic inline
  // and omit the late fee, which showed a smaller balance than /fees/dues.
  //
  // It is deliberately NOT the figure the download gate uses: student-dues.ts
  // carries no late-fee term, so the gate stays the more lenient of the two.
  const today = todayISO();
  // computeDuesBreakdown requires payments pre-scoped to the billed year (done
  // in the query above) and to receipt-bearing statuses. 'refunded' belongs in
  // that set: a partially-refunded payment keeps status 'refunded' with
  // amount_paid intact, and settledAmount() nets out refund_amount per row —
  // dropping those rows would make the whole receipt vanish and overstate dues.
  const dues = computeDuesBreakdown({
    lines: feeLines,
    payments: payments.filter(
      (p) =>
        p.status === "paid" ||
        p.status === "partial" ||
        p.status === "refunded"
    ),
    today,
    yearStartDate: academicYear?.start_date,
    // Priced to their leaving date once they have left, so a student who
    // settled up and moved on is not shown a balance that keeps growing
    // behind them.
    billingCutoff,
  });
  const totalFees = dues.expected;
  const billedToDate = dues.billedToDate;
  const totalPaid = dues.paid;
  // Already floored at 0 and inclusive of any late fee.
  const pending = dues.dues;

  // Lines marked paid: match by fee_structure_id (academic) or
  // bus_stop_id (transport). Both keys live in EffectiveFeeLine.id by
  // construction, so a single Set covers both.
  const paidLineIds = new Set(
    payments
      .filter((p) => p.status === "paid")
      .map((p) => p.fee_structure_id ?? p.bus_stop_id)
      .filter((id): id is string => Boolean(id))
  );

  const content = (
    <div className="space-y-8">
      <div>
        <h1 className="font-heading text-2xl font-bold text-navy-900 dark:text-white">
          My Fees
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          View your fee structure and payment history.
        </p>
      </div>

      {feeLoadError && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{feeLoadError}</p>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="erp-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-navy-900 dark:text-white">
              <CreditCard className="h-5 w-5 text-gold-500" />
              Total Fees
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-navy-900 dark:text-white">
              {formatCurrency(totalFees)}
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              For the full session
            </p>
          </CardContent>
        </Card>

        <Card className="erp-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-navy-900 dark:text-white">
              <CheckCircle className="h-5 w-5 text-green-500" />
              Paid
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-green-600 dark:text-green-400">
              {formatCurrency(totalPaid)}
            </p>
          </CardContent>
        </Card>

        <Card className="erp-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-navy-900 dark:text-white">
              <AlertCircle className="h-5 w-5 text-red-500" />
              Payable Now
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-red-600 dark:text-red-400">
              {formatCurrency(pending)}
            </p>
            {/* Name the surcharge rather than letting it inflate the headline
                unexplained. */}
            {dues.lateFee > 0 && (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                Includes a late fee of {formatCurrency(dues.lateFee)} on overdue
                instalments.
              </p>
            )}
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {billedToDate < totalFees
                ? `Instalments due so far: ${formatCurrency(billedToDate)}. The rest falls due later in the session.`
                : "All instalments for the session have fallen due."}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Fee Breakdown */}
      <Card className="bg-white dark:bg-card rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="text-navy-900 dark:text-white">Fee Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          {feeLines.length === 0 ? (
            <p className="text-center py-8 text-gray-400 dark:text-gray-500 text-sm">
              No fee structures found for your class.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fee Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Frequency</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feeLines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="font-medium">
                      {line.kind === "transport_stop"
                        ? `Transport — ${line.stop_name}`
                        : line.fee_type}
                    </TableCell>
                    <TableCell>{formatCurrency(line.amount)}</TableCell>
                    <TableCell className="capitalize">
                      {line.frequency.replace("_", " ")}
                    </TableCell>
                    <TableCell>
                      {paidLineIds.has(line.id) ? (
                        <Badge className="bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800">
                          Paid
                        </Badge>
                      ) : (
                        <Badge variant="destructive">Due</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Payment History */}
      <Card className="bg-white dark:bg-card rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="text-navy-900 dark:text-white">Payment History</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-center py-8 text-gray-400 dark:text-gray-500 text-sm">
              No payments recorded yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Month</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Receipt</TableHead>
                  <TableHead className="text-right">Download</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{p.payment_date}</TableCell>
                    <TableCell>
                      {p.bus_stop?.name
                        ? `Transport — ${p.bus_stop.name}`
                        : p.fee_structure?.fee_type ?? "--"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatFeeMonth(p.month) ?? "--"}
                    </TableCell>
                    <TableCell>
                      {formatCurrency(paymentDisplayAmount(p))}
                      {isDiscountPayment(p) && (
                        <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                          discount
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {p.receipt_number ?? "--"}
                    </TableCell>
                    <TableCell className="text-right">
                      <ReceiptDownloadButton
                        paymentId={p.id}
                        receiptNumber={p.receipt_number ?? null}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );

  return <PageHandoff skeleton={<FeesSkeleton />}>{content}</PageHandoff>;
}
