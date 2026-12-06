import { Screen } from "@/components/consumer/nav/Screen";
import { Skeleton } from "@/components/shared/Skeleton";

// /reservation/<id>/reschedule's frame (MESITA-6045): RescheduleForm's own
// shape under the "Reschedule" header, the round icon beside the title, the
// explain line, the date, time and party pickers, and the button, in bones
// (Pato, MESITA-2701: "the placeholders must be similar to the page you are
// loading, like the sizes"). It was the reservation page's frame.
export default function Loading() {
  return (
    <Screen title="Reschedule" scrolls>
      <div className="flex flex-col px-4 py-5" aria-busy>
        <div className="flex items-center gap-3">
          <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
        <Skeleton className="mt-3 h-4 w-full" />
        <div className="mt-4 flex flex-col gap-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
        <Skeleton className="mt-5 h-11 w-full rounded-full" />
      </div>
    </Screen>
  );
}
