// Credit while its server data answers (MESITA-5466), in the page's own shape
// (MESITA-5802): one card with the Agreement and Credit line rows (a mark, a
// title over one grey line, a status box and a button), the lines below, and
// the foot.
import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
const ROW = "flex flex-wrap items-center gap-4 px-5 py-4 sm:flex-nowrap sm:px-6";

export default function Loading() {
  return (
    <div className="flex w-full flex-col gap-4 pb-8" aria-busy="true" aria-label="Loading Credit">
      <div className="border-border bg-card divide-border flex flex-col divide-y overflow-hidden rounded-2xl border">
        {[0, 1].map((n) => (
          <div key={n} className={ROW}>
            <div className="flex min-w-0 basis-full items-center gap-4 sm:basis-0 sm:flex-1">
              <div className="bg-muted size-9 shrink-0 animate-pulse rounded-lg" />
              <div className="flex-1 space-y-2">
                <div className={cn(BONE_CLASS, "h-4 w-28")} />
                <div className={cn(BONE_CLASS, "h-3 w-56 max-w-full")} />
              </div>
            </div>
            <div className="flex w-full items-center justify-between gap-4 sm:w-auto">
              <div className={cn(BONE_CLASS, "h-6 w-20 rounded-md")} />
              <div className="bg-muted h-10 w-24 animate-pulse rounded-full" />
            </div>
          </div>
        ))}
        <div className="space-y-3 px-5 py-4 sm:px-6">
          <div className={cn(BONE_CLASS, "h-4 w-32")} />
          {[0, 1].map((n) => (
            <div key={n} className="flex items-center gap-3">
              <div className={cn(BONE_CLASS, "h-4 w-5")} />
              <div className={cn(BONE_CLASS, "h-4 flex-1")} />
              <div className={cn(BONE_CLASS, "h-4 w-20")} />
            </div>
          ))}
        </div>
        <div className="bg-muted/40 px-5 py-3 sm:px-6">
          <div className={cn(BONE_CLASS, "h-3 w-64 max-w-full")} />
        </div>
      </div>
    </div>
  );
}
