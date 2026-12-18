import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

// The plan page's shape (MESITA-6297, MESITA-6553): Free and Premier, then the Upgrades.
export default function PremierLoading() {
  return (
    <div className="flex flex-col gap-4 sm:gap-6" aria-busy="true" aria-label={word("premier.label.loadingPremier")}>
      <div className="@container">
      <div className="grid gap-4 sm:gap-6 @2xl:grid-cols-2">
        {[0, 1].map((n) => (
          <div key={n} className="border-border bg-card rounded-2xl border p-5 sm:p-7">
            <div className={cn(BONE_CLASS, "h-6 w-24")} />
            <div className={cn(BONE_CLASS, "mt-5 h-12 w-36")} />
            <div className="bg-muted mt-5 h-12 w-full animate-pulse rounded-full" />
            {[0, 1, 2, 3].map((r) => (
              <div key={r} className={cn(BONE_CLASS, "mt-3 h-4 w-48 max-w-full")} />
            ))}
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
