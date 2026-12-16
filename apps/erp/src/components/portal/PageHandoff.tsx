import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";

/**
 * <SkeletonHandoff> for a page that returns early while it loads.
 *
 * Return it from both places, `loading` from the early one and the content
 * from the last. Both are the page's root, so React keeps the one instance
 * and it can fade between them.
 */
export function PageHandoff({
  loading = false,
  skeleton,
  children,
}: {
  loading?: boolean;
  skeleton: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <SkeletonHandoff loading={loading} skeleton={skeleton}>
      {children}
    </SkeletonHandoff>
  );
}
