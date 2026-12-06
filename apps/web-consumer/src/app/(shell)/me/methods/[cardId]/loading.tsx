import { Screen } from "@/components/consumer/nav/Screen";
import { Skeleton } from "@/components/shared/Skeleton";

// /me/methods/<cardId>'s frame (MESITA-6045): CardMethodPage's own shape,
// the "Card" header, the card face at its 1.586:1 size, the lines under it
// and the Remove button in bones (Pato, MESITA-2701: "the placeholders must
// be similar to the page you are loading, like the sizes"). It was Add a
// card's frame.
export default function Loading() {
  return (
    <Screen title="Card" paper scrolls>
      <div className="px-4 pt-5 pb-8" aria-busy>
        <Skeleton className="aspect-[1.586/1] w-full rounded-2xl" />
        <div className="mt-4 flex flex-col gap-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <Skeleton className="mt-5 h-11 w-full rounded-full" />
      </div>
    </Screen>
  );
}
