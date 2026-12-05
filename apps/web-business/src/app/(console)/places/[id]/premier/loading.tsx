// Premier while business-premier-get answers (MESITA-3638, 5338), in the
// page's own shape (MESITA-5792): the one card with the level block and its
// two counts, two plan cards (side by side from `sm`, stacked on a phone),
// then the Upgrade rows, so nothing jumps.
import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";

export default function PremierLoading() {
  return (
    <div className="flex flex-col gap-3 pb-8" aria-busy="true" aria-label="Loading Premier">
      <div className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border">
        <div className="px-5 py-5 sm:px-6">
          <div className={cn(BONE_CLASS, "h-8 w-56 max-w-full")} />
          <div className={cn(BONE_CLASS, "mt-2 h-4 w-72 max-w-full")} />
          <div className="mt-4 grid max-w-sm grid-cols-2 gap-3">
            {[0, 1].map((n) => (
              <div key={n} className="bg-muted/40 h-16 rounded-xl" />
            ))}
          </div>
        </div>
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 sm:px-6">
          {[0, 1].map((n) => (
            <div key={n} className="border-border rounded-2xl border p-4">
              <div className={cn(BONE_CLASS, "h-5 w-32")} />
              <div className={cn(BONE_CLASS, "mt-2 h-4 w-40 max-w-full")} />
              <div className={cn(BONE_CLASS, "mt-4 h-8 w-28")} />
              <div className={cn(BONE_CLASS, "mt-2 h-4 w-20")} />
              <div className="bg-muted mt-4 h-11 w-full animate-pulse rounded-full" />
            </div>
          ))}
        </div>
        {[0, 1].map((n) => (
          <div key={n} className="flex min-h-12 items-center gap-5 px-5 py-3 sm:px-6">
            <div className={cn(BONE_CLASS, "h-4 w-16")} />
            <div className={cn(BONE_CLASS, "h-4 flex-1")} />
          </div>
        ))}
      </div>
    </div>
  );
}
