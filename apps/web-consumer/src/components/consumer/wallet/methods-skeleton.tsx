import { Screen } from "@/components/consumer/nav/Screen";
import { Skeleton } from "@/components/shared/Skeleton";

// ONE BOX WHILE PAYMENT METHODS LOADS (Pato, 2026-12-06, MESITA-6269: "when
// payment method starts, loading, the box is not the right size"): the
// route's loading frame drew Screen's own padding plus 16px, and shorter
// rows, so the box jumped out and changed height when the page landed. Both
// now draw this: the page's flush Screen, its 8px margins (MESITA-4591) and
// its 64px rows. A plain module, so the server loading.tsx can read it.

/** A Payment methods row: 64px, 16px in. PaymentMethodsPage's rows too. */
export const METHOD_ROW = "flex min-h-16 w-full items-center gap-3.5 px-4 py-3 text-left";

/** The page's margins: flush Screen, 8px at the sides and top. */
export const METHODS_BODY = "px-2 pt-2 pb-8";

/** WalletLists' WALLET_PANEL, written here because that module is a client one. */
const PANEL = "border-border bg-card mt-2 overflow-hidden rounded-xl border";

/** Three method rows in bones, inside the page's panel. */
export function MethodsPanelSkeleton() {
  return (
    <div className={PANEL} aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className={METHOD_ROW}>
          <Skeleton className="h-8 w-[3.2rem] rounded-md" />
          <Skeleton className="h-4 w-36" />
        </div>
      ))}
    </div>
  );
}

/** The whole screen while /me/methods loads: the page's frame, its panel in bones. */
export function MethodsLoadingScreen() {
  return (
    <Screen title="Payment methods" paper scrolls flush>
      <div className={METHODS_BODY}>
        <MethodsPanelSkeleton />
      </div>
    </Screen>
  );
}
