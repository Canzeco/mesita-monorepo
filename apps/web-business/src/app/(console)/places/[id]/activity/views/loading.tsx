// Views' skeleton (MESITA-5779): the page's own shape, so nothing jumps when
// it lands. The Export bar, the summary grid (Views on a full row on a
// phone, then four pairs; three across from sm) and six log rows of face,
// two lines and the time. Brand tokens only, like MonitorLoading.
import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

export default function Loading() {
  return (
    <div className="flex flex-col gap-4 sm:gap-6" aria-busy="true" aria-label={word("monitor.label.loadingViews")}>
      <div className="flex justify-end">
        <div className={cn(BONE_CLASS, "h-11 w-28 rounded-full")} />
      </div>
      <div className="border-border bg-card overflow-hidden rounded-2xl border">
        <div className="-mr-px -mb-px grid grid-cols-2 sm:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className={`border-border flex flex-col gap-2 border-r border-b px-4 py-4 sm:px-5 ${i === 0 ? "col-span-2 sm:col-span-1" : ""}`}>
              <div className={cn(BONE_CLASS, "h-3.5 w-24 max-w-full")} />
              <div className={cn(BONE_CLASS, "h-7 w-14")} />
            </div>
          ))}
        </div>
      </div>
      <div className="border-border bg-card divide-border divide-y rounded-2xl border">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="grid min-h-14 grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 sm:px-5">
            <div className={cn(BONE_CLASS, "h-8 w-8 rounded-full")} />
            <div className="flex min-w-0 flex-col gap-2">
              <div className={cn(BONE_CLASS, "h-3.5 w-2/3")} />
              <div className={cn(BONE_CLASS, "h-3 w-1/2")} />
            </div>
            <div className={cn(BONE_CLASS, "h-3 w-16 self-start")} />
          </div>
        ))}
      </div>
    </div>
  );
}
