"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GlideIndicator } from "@nkps/shared/components/ui/glide-indicator";
import { cn } from "@nkps/shared/lib/utils";
import { useSession } from "@nkps/shared/components/providers/SessionProvider";
import { findExamTab } from "@/lib/exam-nav";
import { useExamScope } from "./ExamScope";
import { useCanOpen } from "./useCanOpen";

/** The screens inside the current job. Links, not a tablist: each is a page
 *  with its own URL and its own permission. */
export function ExamTabs() {
  const pathname = usePathname();
  const { loading } = useSession();
  const { hrefWithScope } = useExamScope();
  const canOpen = useCanOpen();
  const activeRef = useRef<HTMLAnchorElement>(null);
  const current = findExamTab(pathname);

  const tabs = (current?.section.tabs ?? []).filter(
    (t) => t.href === current?.tab.href || canOpen(t.href)
  );

  // On a phone the strip scrolls; don't leave the current screen off the edge.
  // Again once the other tabs arrive, since they are what pushes it there.
  const tabCount = tabs.length;
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname, tabCount]);

  if (!current) return null;
  // Hold the strip's place until we know what this user may open, so the page
  // doesn't jump down when the other tabs arrive.
  if (!loading && tabs.length < 2) return null;

  return (
    <nav
      aria-label={current.section.label}
      className="relative isolate mb-5 flex gap-1 overflow-x-auto border-b border-gray-200 dark:border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <GlideIndicator
        activeKey={current.tab.href}
        layoutKey={tabCount}
        variant="underline"
        className="bg-gold-500"
      />
      {tabs.map(({ href, label, icon: Icon }) => {
        const active = href === current.tab.href;
        return (
          <Link
            key={href}
            ref={active ? activeRef : undefined}
            href={hrefWithScope(href)}
            prefetch={false}
            data-glide-active={active || undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "text-navy-900 dark:text-white"
                : "text-gray-500 hover:text-navy-900 dark:text-gray-400 dark:hover:text-white"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
