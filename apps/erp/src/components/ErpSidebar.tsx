"use client";

import {
  LayoutDashboard,
  History,
  Users,
  UserCheck,
  GraduationCap,
  BookOpen,
  CreditCard,
  Calendar,
  CheckSquare,
  CalendarDays,
  Clock,
  UserCog,
  Settings2,
  RefreshCw,
  BarChart3,
  Bus,
  Banknote,
  GitPullRequestArrow,
  MapPin,
  ReceiptText,
  Home,
  LayoutGrid,
  NotebookPen,
} from "lucide-react";
import {
  SidebarShell,
  type SidebarSection,
} from "@nkps/shared/components/SidebarShell";
import { AppSwitcher } from "@nkps/shared/components/AppSwitcher";
import { useSidebar } from "@nkps/shared/components/providers/SidebarProvider";
import { AgentMark } from "@nkps/shared/components/icons/AgentMark";
import { EXAM_SECTIONS } from "@/lib/exam-nav";

// The ERP has around sixty destinations. It used to declare all of them under a
// single section whose label was, literally, "ERP" — which is not a category,
// it is the name of the thing you are already inside. On a phone that produced
// one undifferentiated scroll.
//
// These six headings are the actual shape of the work: who is enrolled, what is
// taught, what is examined, what is run day to day, and what it all adds up to.
// Every href is unchanged — this is a reorganisation of the menu, not of the
// app — which also keeps scripts/check-guide-coverage.mjs passing.
const erpSections: SidebarSection[] = [
  {
    // Attendance sits up here rather than under Operations on purpose: it is
    // the one screen that gets opened every single morning.
    label: "Overview",
    items: [
      { kind: "link", icon: LayoutDashboard, label: "Dashboard", href: "/" },
      { kind: "link", icon: CheckSquare, label: "Attendance", href: "/attendance" },
      // Murlipura: the class WhatsApp groups' replacement — opened daily too.
      { kind: "link", icon: NotebookPen, label: "Class Diary", href: "/class-diary" },
      { kind: "link", icon: Calendar, label: "Calendar", href: "/calendar" },
    ],
  },
  {
    label: "People",
    // Two entries, not six. There used to be an Overview hub that duplicated
    // this list (and listed only three of the five), a Registrations link that
    // was a redirect into a tab of Users, and a Teachers page separate from the
    // Teachers TAB inside Staff — two different things wearing one name. Each
    // of those was a menu entry for a piece of plumbing rather than for
    // something the school thinks of as a thing.
    //
    // Users left too, to Administration. What is under People is the school's
    // record of a person: who is enrolled, who is employed, their guardians,
    // their qualifications. Who holds a login and what it may touch is a
    // different question with a different audience — it is admin-only forever,
    // because it is the screen you would use to give yourself more access.
    items: [
      { kind: "link", icon: UserCheck, label: "Students", href: "/people/students" },
      { kind: "link", icon: UserCog, label: "Staff", href: "/people/staff" },
    ],
  },
  {
    label: "Academics",
    items: [
      { kind: "link", icon: LayoutGrid, label: "Overview", href: "/academics" },
      { kind: "link", icon: GraduationCap, label: "Classes", href: "/academics/classes" },
      { kind: "link", icon: BookOpen, label: "Subjects & Assignments", href: "/academics/subjects" },
      { kind: "link", icon: BookOpen, label: "XI–XII Electives", href: "/academics/electives" },
      { kind: "link", icon: CalendarDays, label: "Academic Years", href: "/academics/years" },
      { kind: "link", icon: Home, label: "Houses", href: "/academics/houses" },
      // Non-Scholastic Classes used to sit here despite living at
      // /exams/non-scholastic-assessments. It is mark entry, so it moved to
      // Examinations → Marks Entry.
    ],
  },
  {
    label: "Examinations",
    // Six rows for eighteen screens. Each row is one job, in the order the
    // office works through an exam; the screens inside it are tabs across the
    // top of the page, so moving between them keeps the class and exam you
    // picked. The list itself lives in lib/exam-nav.ts, shared with that tab
    // strip and with the hub.
    items: [
      { kind: "link", icon: LayoutGrid, label: "Overview", href: "/exams", sectionHub: true },
      ...EXAM_SECTIONS.map((section) => ({
        kind: "link" as const,
        icon: section.icon,
        label: section.label,
        href: section.tabs[0].href,
        tabs: section.tabs,
      })),
    ],
  },
  {
    label: "Operations",
    items: [
      {
        kind: "group",
        icon: CreditCard,
        label: "Fees",
        landingHref: "/fees/academic",
        hideOverview: true,
        children: [
          { kind: "link", icon: CreditCard, label: "Academic", href: "/fees/academic" },
          { kind: "link", icon: Banknote, label: "Payment Management", href: "/fees/payments" },
          { kind: "link", icon: ReceiptText, label: "Dues & No-Dues", href: "/fees/dues" },
          { kind: "link", icon: GitPullRequestArrow, label: "Change Requests", href: "/fees/change-requests" },
        ],
      },
      {
        kind: "group",
        icon: Bus,
        label: "Transport",
        landingHref: "/transport",
        children: [
          { kind: "link", icon: MapPin, label: "Stops & Fees", href: "/transport/stops" },
          { kind: "link", icon: Bus, label: "Buses & Routes", href: "/transport/buses" },
          { kind: "link", icon: UserCog, label: "Drivers", href: "/transport/drivers" },
          { kind: "link", icon: UserCheck, label: "Student Assignments", href: "/transport/assignments" },
          { kind: "link", icon: GitPullRequestArrow, label: "Change Requests", href: "/transport/changes" },
        ],
      },
      {
        kind: "group",
        icon: Clock,
        label: "Timetable",
        landingHref: "/timetable",
        // Without this the shell adds its own "Overview" to /timetable, which
        // is the same page as the "Class Timetable" child right below it — two
        // links, one destination. Masters, Sheets & Prints and Fees were each
        // patched for this individually; Timetable was missed.
        hideOverview: true,
        // Four entries, not seven. Templates, Auto Generate, Import and Clash
        // Check are each used a few times a year while the timetable is being
        // built, yet they sat at the same level as the three screens opened
        // every day, and outnumbered them. They now share one hub that lays
        // them out in the order you use them. They kept their URLs, so
        // `activeFor` keeps this entry lit while you are inside one, and
        // `keywords` lets the menu search still find them by name.
        children: [
          { kind: "link", icon: Clock, label: "Class Timetable", href: "/timetable" },
          { kind: "link", icon: UserCog, label: "Teacher Timetable", href: "/timetable/teachers" },
          { kind: "link", icon: RefreshCw, label: "Substitutions", href: "/timetable/substitutions" },
          {
            kind: "link",
            icon: Settings2,
            label: "Setup & Checks",
            href: "/timetable/setup",
            activeFor: [
              "/timetable/templates",
              "/timetable/generate",
              "/timetable/import",
              "/timetable/clashes",
            ],
            keywords: ["period templates", "auto generate", "import excel", "clash check"],
          },
        ],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      { kind: "link", icon: LayoutGrid, label: "Overview", href: "/reports" },
      // First in the list on purpose: it is the fastest route to an answer, and
      // for a long time the page had no sidebar entry at all — the only way in
      // was a card on /reports, so anyone who did not scroll never found it.
      { kind: "link", icon: AgentMark, label: "Ask your school", href: "/reports/ask" },
      { kind: "link", icon: UserCheck, label: "Student Report", href: "/reports/students" },
      { kind: "link", icon: ReceiptText, label: "Fee Report", href: "/reports/students?focus=fees" },
      { kind: "link", icon: CheckSquare, label: "Attendance Report", href: "/reports/students?focus=attendance" },
      { kind: "link", icon: BarChart3, label: "Result Report", href: "/reports/students?focus=results" },
    ],
  },
  {
    // The app's own administration rather than the school's data: portal
    // accounts, what each of them may touch, and the sign-up requests waiting
    // to be approved. Admin-only, so most people never see this heading.
    label: "Administration",
    items: [
      { kind: "link", icon: Users, label: "Users & Access", href: "/administration/users" },
      { kind: "link", icon: History, label: "Audit Log", href: "/administration/audit-log" },
    ],
  },
];

const EDITOR_ALWAYS_ALLOWED = new Set(["/"]);
const PENDING_REGISTRATION_BADGE_HREFS = new Set(["/administration/users"]);
const PENDING_FEE_CHANGE_REQUEST_BADGE_HREFS = new Set(["/fees/change-requests"]);
const PENDING_TRANSPORT_CHANGE_BADGE_HREFS = new Set(["/transport/changes"]);

export function ErpSidebar() {
  const { collapsed } = useSidebar();
  return (
    <SidebarShell
      homeHref="/"
      sections={erpSections}
      headerTitle="NKPS ERP"
      headerSubtitle="Operations"
      editorAlwaysAllowedHrefs={EDITOR_ALWAYS_ALLOWED}
      pendingRegistrationBadgeHrefs={PENDING_REGISTRATION_BADGE_HREFS}
      pendingFeeChangeRequestBadgeHrefs={PENDING_FEE_CHANGE_REQUEST_BADGE_HREFS}
      pendingTransportChangeBadgeHrefs={PENDING_TRANSPORT_CHANGE_BADGE_HREFS}
      settingsHref="/portal/settings?from=erp"
      logoutRedirect="/login"
      footerExtra={<AppSwitcher scope="erp-admin" collapsed={collapsed} />}
    />
  );
}
