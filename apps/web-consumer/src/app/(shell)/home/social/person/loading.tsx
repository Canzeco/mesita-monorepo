import { Skeleton } from "@/components/shared/Skeleton";

// /home/social/person's frame (MESITA-6045): PersonCard's own shape, the
// fixed 48px bar with its hairline, then the identity boxes in bones, the
// card's "opened from its address" state (Pato, MESITA-2701: "the
// placeholders must be similar to the page you are loading, like the
// sizes"). It was Home's frame.
export default function Loading() {
  return (
    <div className="bg-card flex min-h-0 flex-1 flex-col" aria-busy>
      <div className="border-border flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-5">
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="px-5 pt-5">
        <div className="flex flex-col items-center gap-3">
          <Skeleton className="h-24 w-24 rounded-full" />
          <div className="flex w-full gap-3">
            <Skeleton className="h-11 flex-1 rounded-full" />
            <Skeleton className="h-11 flex-1 rounded-full" />
          </div>
          <Skeleton className="h-11 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
