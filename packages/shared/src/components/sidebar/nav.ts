import type { LucideIcon } from "lucide-react";

// The shape of a sidebar, and the handful of questions every renderer of one
// needs to ask. Extracted from SidebarShell when the mobile drawer arrived:
// the two render completely different trees from the same data, and "is this
// item active?" answered two ways is how an active state ends up disagreeing
// with itself between breakpoints.

export type SidebarLink = {
  kind: "link";
  icon: LucideIcon;
  label: string;
  href: string;
  /** Pages that live outside `href` but belong to this entry, so it stays lit
   *  on them — a hub whose tools kept their old URLs. */
  activeFor?: readonly string[];
  /** Extra words the menu search matches, for a hub whose tools no longer
   *  have a row of their own ("clash" should still find Setup & Checks). */
  keywords?: readonly string[];
  /** Sibling screens this one entry stands for, shown as a tab strip on the
   *  page instead of as rows here. Each keeps its own URL and its own grant, so
   *  the entry lights up on all of them, appears if the user may open ANY of
   *  them (landing on the first they may), and menu search lists each by name. */
  tabs?: readonly SidebarTab[];
  /** This section's landing page. It has no grant of its own, so it shows to
   *  anyone who can open at least one other row in the section. */
  sectionHub?: boolean;
};

export type SidebarTab = { label: string; href: string; icon: LucideIcon };

export type SidebarGroup = {
  kind: "group";
  icon: LucideIcon;
  label: string;
  landingHref: string;
  children: SidebarItem[];
  /** The group's own landing page is reachable some other way, so don't offer
   *  an "Overview" row for it. */
  hideOverview?: boolean;
};

export type SidebarItem = SidebarLink | SidebarGroup;

export type SidebarSection = {
  label: string;
  items: SidebarItem[];
};

/**
 * Is `pathname` this link, or somewhere inside it?
 *
 * The `href !== "/"` guard matters: every path starts with "/", so without it
 * the dashboard link is permanently active and nothing else ever looks
 * selected.
 */
export function isLinkActive(href: string, pathname: string): boolean {
  if (href === pathname) return true;
  if (href === "/") return false;
  return pathname.startsWith(href + "/");
}

/**
 * How specifically `pathname` matches this link: the length of the longest of
 * its href / activeFor / tab prefixes that matches, or -1 for none.
 */
function linkMatchLength(link: SidebarLink, pathname: string): number {
  let best = -1;
  const hrefs = [
    link.href,
    ...(link.activeFor ?? []),
    ...(link.tabs ?? []).map((t) => t.href),
  ];
  for (const href of hrefs) {
    if (isLinkActive(href, pathname) && href.length > best) best = href.length;
  }
  return best;
}

/**
 * The one link that should look selected: the longest href that matches.
 *
 * `isLinkActive` alone is a prefix test, so /timetable/substitutions matches
 * both "Substitutions" and "Class Timetable" (/timetable) and the two rows lit
 * up together. Wherever one link's href sits inside another's, the deeper one
 * is the page you are actually on.
 */
export function activeLinkHref(
  sections: readonly SidebarSection[],
  pathname: string
): string | null {
  let best: string | null = null;
  let bestLength = -1;
  const walk = (items: readonly SidebarItem[]) => {
    for (const item of items) {
      if (item.kind === "group") {
        walk(item.children);
        continue;
      }
      const length = linkMatchLength(item, pathname);
      if (length > bestLength) {
        best = item.href;
        bestLength = length;
      }
    }
  };
  for (const section of sections) walk(section.items);
  return best;
}

export function groupContainsActive(
  group: SidebarGroup,
  pathname: string
): boolean {
  if (pathname === group.landingHref) return true;
  return group.children.some((child) =>
    child.kind === "link"
      ? linkMatchLength(child, pathname) >= 0
      : groupContainsActive(child, pathname)
  );
}

/**
 * Is the current route anywhere inside this section?
 *
 * Which is what decides whether a collapsible section starts open. Built from
 * the two helpers above so the desktop pane and the mobile drawer cannot
 * disagree about which section you are standing in.
 */
export function sectionContainsActive(
  section: SidebarSection,
  pathname: string
): boolean {
  return section.items.some((item) =>
    item.kind === "link"
      ? linkMatchLength(item, pathname) >= 0
      : groupContainsActive(item, pathname)
  );
}

/** A leaf destination plus the category path that leads to it. */
export type FlatDestination = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** ["Examinations", "Sheets & Prints"] — shown under a search result so the
   *  match is identifiable when two sections both have a "Results". */
  trail: string[];
  keywords?: readonly string[];
};

export function flattenSections(
  sections: readonly SidebarSection[]
): FlatDestination[] {
  const out: FlatDestination[] = [];
  const seen = new Set<string>();

  const walk = (items: readonly SidebarItem[], trail: string[]) => {
    for (const item of items) {
      if (item.kind === "link" && item.tabs) {
        // Someone searching "white sheet" wants the White Sheet, not the
        // entry it is filed under.
        for (const tab of item.tabs) {
          if (seen.has(tab.href)) continue;
          seen.add(tab.href);
          out.push({ ...tab, trail: [...trail, item.label] });
        }
      } else if (item.kind === "link") {
        // Hrefs can repeat across sections (the report shortcuts are the same
        // page with different query strings, and "Timetable" appears under
        // both Operations and Examinations). First one wins; a search result
        // list with the same row twice looks broken.
        if (seen.has(item.href)) continue;
        seen.add(item.href);
        out.push({
          href: item.href,
          label: item.label,
          icon: item.icon,
          trail,
          keywords: item.keywords,
        });
      } else {
        walk(item.children, [...trail, item.label]);
      }
    }
  };

  for (const section of sections) walk(section.items, [section.label]);
  return out;
}

/**
 * Every path the sidebar can reach, query strings stripped.
 *
 * Includes group landing pages, which `flattenSections` skips because they are
 * not leaves — /people is a real page with an "Overview" row pointing at it.
 * Query strings go because this is compared against `usePathname()`, which
 * never carries one: /reports/students?focus=fees and /reports/students are the
 * same screen as far as "am I on a destination?" is concerned.
 */
export function collectNavHrefs(
  sections: readonly SidebarSection[]
): Set<string> {
  const out = new Set<string>();
  const walk = (items: readonly SidebarItem[]) => {
    for (const item of items) {
      if (item.kind === "link") {
        out.add(item.href.split("?")[0]);
        for (const tab of item.tabs ?? []) out.add(tab.href);
      } else {
        out.add(item.landingHref.split("?")[0]);
        walk(item.children);
      }
    }
  };
  for (const section of sections) walk(section.items);
  return out;
}

/**
 * Every token has to match somewhere in the label or its trail, so "exam
 * sheet" finds Examinations → Sheets & Prints → White Sheet without the user
 * having to guess which word the page actually calls itself.
 */
export function searchDestinations(
  destinations: readonly FlatDestination[],
  query: string
): FlatDestination[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const scored = destinations
    .map((d) => {
      const label = d.label.toLowerCase();
      const haystack = `${d.trail.join(" ")} ${d.label} ${(d.keywords ?? []).join(" ")}`.toLowerCase();
      if (!tokens.every((t) => haystack.includes(t))) return null;
      // A hit in the destination's own name beats one that only matched its
      // category, and a name that starts with the query beats one that merely
      // contains it — typing "res" should surface Results, not every page
      // filed under it.
      const first = tokens[0];
      const rank = label.startsWith(first) ? 0 : label.includes(first) ? 1 : 2;
      return { d, rank };
    })
    .filter((x): x is { d: FlatDestination; rank: number } => x !== null);

  scored.sort((a, b) => a.rank - b.rank);
  return scored.map((x) => x.d);
}
