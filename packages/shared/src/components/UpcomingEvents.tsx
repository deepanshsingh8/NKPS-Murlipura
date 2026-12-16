"use client";

import { useEffect, useState } from "react";
import { createClient } from "@nkps/shared/lib/supabase/client";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { Badge } from "@nkps/shared/components/ui/badge";
import { CalendarDays } from "lucide-react";
import type { CalendarEvent, CalendarEventType } from "@nkps/shared/types";
import { todayISO } from "@nkps/shared/lib/date";
// Both maps used to be re-declared here, and the local copy of the colours
// had no `dark:` pairs at all — so every event chip rendered as a near-white
// block on a dark surface, in both apps, since this component is shared.
import {
  EVENT_TYPE_COLORS,
  EVENT_TYPE_LABELS,
} from "@nkps/shared/lib/constants/calendar";



interface UpcomingEventsProps {
  limit?: number;
  classId?: string;
  classIds?: string[];
  /**
   * When true, always include school-wide (class_id IS NULL) events even if
   * classIds is empty. Useful for role pages where the user has no enrolled
   * class yet — they should still see holidays, PTA meetings, etc.
   */
  includeSchoolWide?: boolean;
}

export function UpcomingEvents({
  limit = 5,
  classId,
  classIds,
  includeSchoolWide = false,
}: UpcomingEventsProps) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);

  // Normalize to a sorted, stable JSON key so the effect re-runs on content
  // change but not on unrelated array identity changes.
  const resolvedClassIds = classIds ?? (classId ? [classId] : []);
  const classIdsKey = [...resolvedClassIds].sort().join(",");

  useEffect(() => {
    async function fetchEvents() {
      const supabase = createClient();
      const today = todayISO();

      // Portal calendars must never surface admin-internal events. RLS on
      // calendar_events is permissive (USING true), so the is_public gate is
      // enforced here on every role-facing read.
      let query = supabase
        .from("calendar_events")
        .select("*")
        .eq("is_public", true)
        .gte("start_date", today)
        .order("start_date", { ascending: true })
        .limit(limit);

      const ids = classIdsKey ? classIdsKey.split(",") : [];
      if (ids.length === 1) {
        query = query.or(`class_id.is.null,class_id.eq.${ids[0]}`);
      } else if (ids.length > 1) {
        query = query.or(
          `class_id.is.null,class_id.in.(${ids.join(",")})`
        );
      } else if (includeSchoolWide) {
        query = query.is("class_id", null);
      }

      const { data } = await query;
      setEvents((data as CalendarEvent[]) ?? []);
      setLoading(false);
    }

    fetchEvents();
  }, [limit, classIdsKey, includeSchoolWide]);

  return (
    <SkeletonHandoff
      loading={loading}
      skeleton={<EventRowsSkeleton count={Math.min(limit, 3)} />}
    >
      <EventRows events={events} />
    </SkeletonHandoff>
  );
}

function EventRowsSkeleton({ count }: { count: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="rounded-xl">
          <CardContent className="py-3 px-4">
            <div className="flex h-11 animate-pulse items-center gap-3">
              <div className="h-10 w-12 shrink-0 rounded bg-gray-200 dark:bg-muted" />
              <div className="h-10 w-px bg-gray-200 dark:bg-border" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-2/5 rounded bg-gray-200 dark:bg-muted" />
                <div className="h-3 w-3/5 rounded bg-gray-200 dark:bg-muted" />
              </div>
              <div className="h-5 w-16 rounded-full bg-gray-200 dark:bg-muted" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function EventRows({ events }: { events: CalendarEvent[] }) {
  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
  };

  if (events.length === 0) {
    return (
      <Card className="rounded-xl">
        <CardContent className="flex items-center justify-center py-12">
          <div className="text-center text-gray-400 dark:text-gray-500">
            <CalendarDays className="h-10 w-10 mx-auto mb-3 opacity-50" />
            <p className="text-sm">No upcoming events</p>
            <p className="text-xs text-gray-300 dark:text-gray-600 mt-1">
              Events will appear here when scheduled
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {events.map((evt) => (
        <Card key={evt.id} className="rounded-xl">
          <CardContent className="py-3 px-4">
            <div className="flex items-center gap-3">
              <div className="flex-shrink-0 w-12 text-center">
                <p className="text-lg font-bold text-navy-900 dark:text-white">
                  {formatDate(evt.start_date).split(" ")[0]}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 uppercase">
                  {formatDate(evt.start_date).split(" ")[1]}
                </p>
              </div>
              <div className="h-10 w-px bg-gray-200 dark:bg-border" />
              <div className="flex-1 min-w-0">
                <p className="font-medium text-navy-900 dark:text-white text-sm truncate">
                  {evt.title}
                </p>
                {evt.description && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                    {evt.description}
                  </p>
                )}
              </div>
              <Badge
                className={
                  EVENT_TYPE_COLORS[evt.event_type] ?? EVENT_TYPE_COLORS.other
                }
              >
                {EVENT_TYPE_LABELS[evt.event_type] ?? evt.event_type}
              </Badge>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
