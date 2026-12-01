import { Skeleton } from "@/components/shared/Skeleton";

/** A bill or a receipt in bones while it loads. No side padding: every
 *  caller's body is already 16px in (MESITA-5319; it was 32px). */
export function GuestPayLoading() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 py-4" data-guest-pay="loading" aria-busy aria-label="Loading your bill">
      <Skeleton className="h-40 w-full rounded-2xl" />
      <Skeleton className="h-14 w-full rounded-2xl" />
      <Skeleton className="h-14 w-full rounded-2xl" />
      <Skeleton className="mt-auto h-12 w-full rounded-full" />
    </div>
  );
}

