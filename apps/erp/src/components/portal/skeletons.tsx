import { Card, CardContent, CardHeader } from "@nkps/shared/components/ui/card";
import { cn } from "@nkps/shared/lib/utils";

/**
 * Stand-ins for the portal pages while they load. The same component is used
 * by the page (inside <SkeletonHandoff>) and by the portal's loading.tsx, so
 * opening a page shows one skeleton, not two.
 *
 * "Body" variants are the part that reloads when a parent switches child.
 */

const TILES = "grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5";
const PLAIN_CARD = "bg-white dark:bg-card rounded-2xl";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function Bone({ className }: { className?: string }) {
  return (
    <div className={cn("animate-pulse rounded bg-gray-200 dark:bg-muted", className)} />
  );
}

function PageHeader() {
  return (
    <div className="space-y-2 pb-1">
      <Bone className="h-8 w-48" />
      <Bone className="h-4 w-72 max-w-full" />
    </div>
  );
}

function CardTitleBone({ className }: { className?: string }) {
  return (
    <CardHeader>
      <Bone className={cn("h-5 w-40", className)} />
    </CardHeader>
  );
}

/** Table-shaped rows, for the inside of a card that is already on screen. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div>
      <Bone className="h-10 rounded-md" />
      {range(rows).map((i) => (
        <div
          key={i}
          className="flex h-11 items-center gap-4 border-b border-gray-100 last:border-0 dark:border-border"
        >
          <Bone className="h-4 flex-1" />
          <Bone className="h-4 w-16" />
          <Bone className="h-4 w-12" />
        </div>
      ))}
    </div>
  );
}

export function TableCardSkeleton({ rows }: { rows?: number }) {
  return (
    <Card className={PLAIN_CARD}>
      <CardTitleBone />
      <CardContent>
        <RowsSkeleton rows={rows} />
      </CardContent>
    </Card>
  );
}

// ── Home pages ───────────────────────────────────────────────────────────────

function Welcome() {
  return (
    <div className="space-y-2">
      <Bone className="h-4 w-24" />
      <Bone className="h-8 w-64 max-w-full" />
      <Bone className="h-4 w-80 max-w-full" />
    </div>
  );
}

function StatTile({ className }: { className?: string }) {
  return (
    <div className={cn("erp-stat-card", className)}>
      <div className="mb-3 flex items-center gap-3">
        <Bone className="h-10 w-10 shrink-0 rounded-xl" />
        <Bone className="h-4 w-20" />
      </div>
      <Bone className="h-9 w-16" />
      <Bone className="mt-2 h-3 w-24" />
    </div>
  );
}

function QuickLinks() {
  return (
    <div>
      <Bone className="mb-4 h-7 w-32" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {range(4).map((i) => (
          <Bone key={i} className="h-11 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

// Sized to the card <UpcomingEvents> shows while it loads its own list.
function Events() {
  return (
    <div>
      <Bone className="mb-4 h-7 w-44" />
      <Card className="h-38" />
    </div>
  );
}

export function StudentHomeSkeleton() {
  return (
    <div className="space-y-8">
      <Welcome />
      <div className={TILES}>
        <StatTile />
        <StatTile />
        <StatTile className="col-span-2 md:col-span-1" />
      </div>
      <QuickLinks />
      <Events />
    </div>
  );
}

export function TeacherHomeSkeleton() {
  return (
    <div className="space-y-8">
      <Welcome />
      <Bone className="h-27 rounded-2xl" />
      <div className={TILES}>
        <StatTile />
        <StatTile />
        <StatTile />
      </div>
      <QuickLinks />
      <div>
        <Bone className="mb-4 h-7 w-44" />
        <div className="erp-card divide-y divide-gray-100 dark:divide-border">
          {range(4).map((i) => (
            <div key={i} className="flex h-15 items-center gap-4 px-4">
              <Bone className="h-4 w-16" />
              <Bone className="h-4 w-40" />
            </div>
          ))}
        </div>
      </div>
      <Events />
    </div>
  );
}

export function ParentHomeSkeleton() {
  return (
    <div className="space-y-8">
      <Welcome />
      <div>
        <div className="mb-4 flex items-center justify-between">
          <Bone className="h-7 w-36" />
          <Bone className="h-7 w-24 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {range(2).map((i) => (
            <Card key={i} className="erp-card">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Bone className="h-10 w-10 shrink-0 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Bone className="h-4 w-40 max-w-full" />
                    <Bone className="h-3 w-28" />
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <Bone className="mb-4 h-5 w-48 max-w-full" />
                <div className="flex gap-2">
                  {range(3).map((j) => (
                    <Bone key={j} className="h-8 w-22 rounded-lg" />
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      <QuickLinks />
      <Events />
    </div>
  );
}

// ── Fees ─────────────────────────────────────────────────────────────────────

export function FeesBodySkeleton() {
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {range(3).map((i) => (
          <Card key={i} className="erp-card">
            <CardTitleBone className="h-6 w-28" />
            <CardContent>
              <Bone className="h-9 w-32" />
              <Bone className="mt-2 h-3 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>
      <TableCardSkeleton rows={4} />
      <TableCardSkeleton rows={4} />
    </div>
  );
}

export function FeesSkeleton() {
  return (
    <div className="space-y-8">
      <PageHeader />
      <FeesBodySkeleton />
    </div>
  );
}

// ── Results ──────────────────────────────────────────────────────────────────

export function ResultsBodySkeleton() {
  return (
    <div>
      <div className="mb-6 flex gap-4">
        {range(3).map((i) => (
          <Bone key={i} className="h-8 w-24" />
        ))}
      </div>
      <TableCardSkeleton rows={6} />
    </div>
  );
}

export function ResultsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader />
        <Bone className="h-8 w-48 rounded-lg" />
      </div>
      <ResultsBodySkeleton />
    </div>
  );
}

// ── Attendance ───────────────────────────────────────────────────────────────

function CountTile({ className }: { className?: string }) {
  return (
    <Card className={cn("erp-card", className)}>
      <CardContent className="flex flex-col items-center gap-2 p-4">
        <Bone className="h-5 w-5 rounded-full" />
        <Bone className="h-7 w-12" />
        <Bone className="h-3 w-16" />
      </CardContent>
    </Card>
  );
}

export function AttendanceBodySkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {range(4).map((i) => (
          <CountTile key={i} />
        ))}
        <CountTile className="col-span-2 md:col-span-1" />
      </div>
      <Card className="erp-card">
        <CardContent className="space-y-3 p-6">
          <Bone className="h-4 w-36" />
          <Bone className="h-1.5 rounded-full" />
        </CardContent>
      </Card>
      <Card className="erp-card">
        <CardHeader className="flex flex-row items-center justify-between">
          <Bone className="h-5 w-40" />
          <Bone className="h-7 w-28 rounded-md" />
        </CardHeader>
        <CardContent>
          <Bone className="mb-4 h-4 w-64 max-w-full" />
          <Bone className="mb-1 h-6" />
          <div className="grid grid-cols-7 gap-1"> {/* mobile-layout-ok: a month is seven days wide on every screen */}
            {range(35).map((i) => (
              <Bone key={i} className="aspect-square rounded-md" />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function AttendanceSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <AttendanceBodySkeleton />
    </div>
  );
}

// ── Admit cards ──────────────────────────────────────────────────────────────

export function AdmitCardsBodySkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {range(2).map((i) => (
        <Card key={i} className={PLAIN_CARD}>
          <CardContent className="space-y-3 pt-6">
            <div className="space-y-2">
              <Bone className="h-6 w-40" />
              <Bone className="h-3 w-48 max-w-full" />
            </div>
            <Bone className="h-7 rounded-lg" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function AdmitCardsSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <AdmitCardsBodySkeleton />
    </div>
  );
}

// ── Timetable ────────────────────────────────────────────────────────────────

function WeekCard() {
  return (
    <Card className={cn(PLAIN_CARD, "shadow-sm")}>
      <CardTitleBone />
      <CardContent className="space-y-1">
        <Bone className="h-9" />
        {range(6).map((i) => (
          <Bone key={i} className="h-14" />
        ))}
      </CardContent>
    </Card>
  );
}

export function TimetableBodySkeleton() {
  return (
    <div className="space-y-6">
      <Card className={cn(PLAIN_CARD, "shadow-sm")}>
        <CardTitleBone className="w-32" />
        <CardContent className="divide-y divide-gray-100 dark:divide-border">
          {range(6).map((i) => (
            <div key={i} className="flex h-14 items-center gap-4">
              <Bone className="h-3 w-16" />
              <Bone className="h-4 w-40" />
            </div>
          ))}
        </CardContent>
      </Card>
      <WeekCard />
    </div>
  );
}

export function TimetableSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <TimetableBodySkeleton />
    </div>
  );
}

export function TeacherTimetableSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <WeekCard />
    </div>
  );
}

// ── Transport ────────────────────────────────────────────────────────────────

export function TransportBodySkeleton() {
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {range(4).map((i) => (
          <Card key={i} className="erp-card">
            <CardTitleBone className="h-6 w-24" />
            <CardContent>
              <Bone className="h-7 w-28" />
              <Bone className="mt-1 h-4 w-24" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className={cn(PLAIN_CARD, "shadow-sm")}>
        <CardTitleBone />
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {range(4).map((i) => (
              <Bone key={i} className="h-11 rounded-lg sm:h-8" />
            ))}
          </div>
          <Bone className="h-16 rounded-lg" />
        </CardContent>
      </Card>
      <TableCardSkeleton rows={2} />
    </div>
  );
}

export function TransportSkeleton() {
  return (
    <div className="space-y-8">
      <PageHeader />
      <TransportBodySkeleton />
    </div>
  );
}

// ── PTM notes ────────────────────────────────────────────────────────────────

export function MeetingsSkeleton() {
  return (
    <div className="space-y-4">
      {range(2).map((i) => (
        <div
          key={i}
          className="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-border"
        >
          <Bone className="h-5 w-44" />
          <Bone className="h-3 w-28" />
          <Bone className="h-4 w-full" />
          <Bone className="h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function PtmSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <Card>
        <CardTitleBone />
        <CardContent>
          <Bone className="h-11 w-44 rounded-lg sm:h-8" />
        </CardContent>
      </Card>
      <Card>
        <CardTitleBone />
        <CardContent>
          <MeetingsSkeleton />
        </CardContent>
      </Card>
    </div>
  );
}

// ── Teacher and office screens ───────────────────────────────────────────────

/** A screen that asks for a class (and maybe more) before it shows anything. */
export function PickerSkeleton({ fields }: { fields: 2 | 3 }) {
  return (
    <div className="space-y-6">
      <PageHeader />
      <Card className={PLAIN_CARD}>
        <CardContent
          className={cn(
            "grid grid-cols-1 gap-4 pt-6",
            fields === 3 ? "md:grid-cols-3" : "md:grid-cols-2"
          )}
        >
          {range(fields).map((i) => (
            <div key={i} className="space-y-2">
              <Bone className="h-5 w-20" />
              <Bone className="h-11 rounded-lg sm:h-8" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function RosterSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <TableCardSkeleton rows={8} />
    </div>
  );
}

export function AttendanceReportSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {range(4).map((i) => (
          <CountTile key={i} />
        ))}
      </div>
      <Card className="erp-card">
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row">
          <Bone className="h-14 flex-1 rounded-lg" />
          <Bone className="h-14 rounded-lg sm:w-44" />
          <Bone className="h-14 rounded-lg sm:w-44" />
        </CardContent>
      </Card>
      <TableCardSkeleton rows={8} />
    </div>
  );
}

/** For screens with no skeleton of their own: a title and one block. */
export function PlainPageSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeader />
      <Card className="h-38" />
    </div>
  );
}
