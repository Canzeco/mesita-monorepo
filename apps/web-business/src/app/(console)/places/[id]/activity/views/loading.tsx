// Engagement's skeleton (MESITA-5779, MESITA-7650): the page's own shape, so
// nothing jumps when it lands. The Export bar, the three numbers, the three
// charts and six log rows of face, two lines and the time. Brand tokens only,
// like MonitorLoading.
import { BONE_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

export default function Loading() {
  return (
    <div className="flex flex-col gap-4 sm:gap-6" aria-busy="true" aria-label={word("monitor.label.loadingViews")}>
      <div className="flex justify-end">
        <div className={cn(BONE_CLASS, "h-11 w-28 rounded-full")} />
      </div>
      <div className="bg-ds-paper rounded-ds-xl overflow-hidden">
        <div className="-mr-px -mb-px grid grid-cols-1 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="border-hairline flex flex-col gap-2 border-r border-b p-4 sm:px-6 sm:py-6">
              <div className={cn(BONE_CLASS, "h-3.5 w-16")} />
              <div className={cn(BONE_CLASS, "h-9 w-20")} />
              <div className={cn(BONE_CLASS, "h-3.5 w-40 max-w-full")} />
            </div>
          ))}
        </div>
      </div>
      <div className="bg-ds-paper rounded-ds-xl overflow-hidden">
        <div className="-mr-px -mb-px grid grid-cols-1 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="border-hairline flex flex-col gap-4 border-r border-b p-4 sm:px-6 sm:py-6">
              <div className={cn(BONE_CLASS, "h-3.5 w-28")} />
              <div className={cn(BONE_CLASS, "h-40 w-full")} />
            </div>
          ))}
        </div>
      </div>
      <div className="bg-ds-paper divide-hairline divide-y overflow-hidden rounded-ds-xl">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="grid min-h-14 grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 sm:px-5">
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
