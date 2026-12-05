import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// Onboard while its server data answers (MESITA-5597): the progress strip's
// bones (MESITA-5770: a line and three bars), then three steps, one row each.
export default function Loading() {
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="border-border bg-card flex flex-col gap-4 rounded-2xl border p-5 sm:p-6" aria-hidden>
        <div className="flex flex-col gap-2">
          <div className="bg-muted h-3 w-20 animate-pulse rounded" />
          <div className="bg-muted h-5 w-64 max-w-full animate-pulse rounded" />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <div className="bg-muted h-1.5 animate-pulse rounded-full" />
              <div className="bg-muted h-3 w-16 max-w-full animate-pulse rounded" />
            </div>
          ))}
        </div>
      </div>
      <PlacePageLoading label="Onboard" cards={[1, 1, 1]} />
    </div>
  );
}
