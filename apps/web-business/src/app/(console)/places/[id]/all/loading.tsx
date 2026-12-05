import { BONE_CLASS } from "@/components/ui/manage";

// All while the route answers (MESITA-5466), in the page's own shape
// (MESITA-5807): two sections, each a heading and its line over the list, one
// card of rows on a phone and tiles from `sm`, as ProductCatalog lays them.
const GRID =
  "border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:rounded-none sm:border-0 sm:bg-transparent xl:grid-cols-3 2xl:grid-cols-4";
const TILE = "sm:border-border sm:bg-card flex gap-3 px-4 py-4 sm:flex-col sm:gap-4 sm:rounded-2xl sm:border sm:p-6";

function Section({ tiles }: { tiles: number }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className={`${BONE_CLASS} h-6 w-40`} />
        <div className={`${BONE_CLASS} h-4 w-64 max-w-full`} />
      </div>
      <div className={GRID}>
        {Array.from({ length: tiles }, (_, i) => (
          <div key={i} className={TILE}>
            <div className={`${BONE_CLASS} size-10 shrink-0 rounded-xl sm:size-11`} />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className={`${BONE_CLASS} h-4 w-32`} />
              <div className={`${BONE_CLASS} h-3.5 w-full`} />
              <div className={`${BONE_CLASS} h-3.5 w-3/4`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Loading() {
  return (
    <div className="flex w-full flex-col gap-10 pb-8" aria-busy="true" aria-label="Loading All">
      <Section tiles={4} />
      <Section tiles={6} />
    </div>
  );
}
