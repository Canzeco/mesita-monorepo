"use client";

import { ChevronRight, Plus } from "lucide-react";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { Skeleton } from "@/components/shared/Skeleton";
import { SavedCardChip } from "@/components/consumer/wallet/WalletLists";
import { brandLabel } from "@/lib/api/cards";
import type { Wallet } from "@/lib/api/wallet";
import { defaultMethod, useBrowserWallets } from "@/lib/pay-wallet";
import { href } from "@/lib/routes/href";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { ApplePayChip, GooglePayChip } from "./wallet-chips";
import { PAY_ROW, PAY_ROW_TEXT, PAY_THUMB, SECTION_CARD, SECTION_TITLE } from "./pay-sections";

// PAYMENT METHOD ON PAY (Pato, 2026-12-06, MESITA-6212: "Add payment method
// here"): one card, one row, the method that buys credits now (the same
// answer Me › Method and checkout give, lib/pay-wallet defaultMethod), or
// "Add a payment method" with none. The row opens Me › Method, where cards
// are added, removed and the default picked. It reads the Wallet's own read
// (`withCards`), so the page makes no second call.

export function PayMethodCard({ wallet, failed }: { wallet: Wallet | null; failed: boolean }) {
  const getSupabase = useLazyBrowserSupabase();
  const here = useBrowserWallets(getSupabase);
  const loading = !failed && wallet === null;
  const way = wallet ? defaultMethod(wallet.pay_method, wallet.cards ?? [], here) : null;
  const face =
    way?.kind === "card"
      ? { chip: <SavedCardChip brand={way.card.brand} last4={way.card.last4} />, title: `${brandLabel(way.card.brand)} •••• ${way.card.last4}` }
      : way?.kind === "apple_pay"
        ? { chip: <ApplePayChip />, title: "Apple Pay" }
        : way?.kind === "google_pay"
          ? { chip: <GooglePayChip />, title: "Google Pay" }
          : { chip: <AddMethodChip />, title: "Add a payment method" };
  return (
    <section className={cn(SECTION_CARD, "shrink-0")} aria-labelledby="pay-method" data-pay-method>
      <h2 id="pay-method" className={SECTION_TITLE}>
        Payment Method
      </h2>
      {/* A SUB-BOX, LIKE CREDITS' ROWS (Pato, 2026-12-06, MESITA-6263: "i
          don't like that payment method is not in a sub box but credits
          is"): the row is a bordered rounded box 8px inside the card, the
          shape of Add Loyalty Card (WalletSection). */}
      <div className="p-2">
        {loading ? (
          <div className={cn(PAY_ROW, METHOD_BOX)} aria-hidden>
            <Skeleton className="h-8 w-[3.2rem] rounded-md" />
            <Skeleton className="h-4 w-32 rounded" />
          </div>
        ) : (
          <PushLink href={href("meMethods")} className={cn(PAY_ROW, METHOD_BOX, "hover:bg-muted transition")} data-pay-method-row={way?.kind ?? "add"}>
            {face.chip}
            <span className={cn(PAY_ROW_TEXT, "min-w-0 flex-1 truncate")}>{face.title}</span>
            <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
          </PushLink>
        )}
      </div>
    </section>
  );
}

/** The card while /pay loads (MESITA-5317: the frame draws the real box). */
export function PayMethodCardLoading() {
  return (
    <div className={cn(SECTION_CARD, "shrink-0")} aria-hidden>
      <p className={SECTION_TITLE}>Payment Method</p>
      <div className="p-2">
        <div className={cn(PAY_ROW, METHOD_BOX)}>
          <Skeleton className="h-8 w-[3.2rem] rounded-md" />
          <Skeleton className="h-4 w-32 rounded" />
        </div>
      </div>
    </div>
  );
}

/** The row's own box: Add Loyalty Card's border and corners (MESITA-6263). */
const METHOD_BOX = "bg-card border-border rounded-xl border";

/** THE GREY + CHIP (Pato, 2026-12-06, MESITA-6266: "add same gray background
 *  to Payment Method as the one it uses for Loyalty Cards"): Add Loyalty
 *  Card's filled chip (WalletSection), not the dashed outline (AddChip). */
function AddMethodChip() {
  return (
    <span className={cn(PAY_THUMB, "bg-muted text-foreground")} aria-hidden>
      <Plus className="h-4 w-4" strokeWidth={2.25} />
    </span>
  );
}
