"use client";

import { useCallback } from "react";
import { useSession } from "@nkps/shared/components/providers/SessionProvider";
import { featureKeyForPath } from "@nkps/shared/lib/permissions";

/**
 * May the signed-in user open this admin screen? Same answer as the sidebar
 * and the route gate, because it asks the same resolver. False while the
 * session is loading. This only decides what is offered — the proxy and the
 * API routes are what enforce it.
 */
export function useCanOpen(): (href: string) => boolean {
  const { profile, editorPermissions } = useSession();
  const isAdmin = profile?.role === "admin";
  return useCallback(
    (href: string) => {
      if (isAdmin) return true;
      const key = featureKeyForPath(href);
      return key ? (editorPermissions?.has(key) ?? false) : false;
    },
    [isAdmin, editorPermissions]
  );
}
