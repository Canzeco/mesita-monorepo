import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";

// The plan page's shape (MESITA-6297): the plan card, Free · Pro · Max, the Upgrades.
export default function PremierLoading() {
  return (
    <div className="flex flex-col gap-4 pb-8" aria-busy="true" aria-label="Loading Premier">
      <div className="border-border bg-card rounded-2xl border p-5 sm:p-6">
        <div className={cn(BONE_CLASS, "h-8 w-56 max-w-full")} />
        <div className={cn(BONE_CLASS, "mt-2 h-4 w-72 max-w-full")} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((n) => (
          <div key={n} className="border-border bg-card rounded-3xl border p-6 sm:p-7">
            <div className={cn(BONE_CLASS, "h-6 w-24")} />
            <div className={cn(BONE_CLASS, "mt-2 h-4 w-40 max-w-full")} />
            <div className={cn(BONE_CLASS, "mt-5 h-12 w-36")} />
            <div className="bg-muted mt-5 h-11 w-full animate-pulse rounded-full" />
            {[0, 1, 2, 3].map((r) => (
              <div key={r} className={cn(BONE_CLASS, "mt-3 h-4 w-48 max-w-full")} />
            ))}
          </div>
        ))}
      </div>
      <div className="border-border bg-card rounded-2xl border px-5 py-4 sm:px-6">
        <div className={cn(BONE_CLASS, "h-4 w-80 max-w-full")} />
      </div>
    </div>
  );
}
