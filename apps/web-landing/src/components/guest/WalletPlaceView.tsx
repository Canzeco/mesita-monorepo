"use client";

import Link from "next/link";
import { SizedImg } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";

// A PLACE'S PRINTED QR ON THE WEB (MESITA-8190), in the gift page's card. A
// phone with Mesita Wallet never lands here once the store build is out; the
// link under the button is for one that did. No store button until there is
// a store page to open.
export function WalletPlaceView({
  name,
  photo,
  href,
  walletLink,
}: {
  name: string;
  photo: string | null;
  /** The place's own page, /place/<slug>. */
  href: string;
  /** mesita-wallet://place/<id>/add; null when the id is not a place's. */
  walletLink: string | null;
}) {
  const t = useT();
  return (
    <div className="guest-web bg-background flex flex-1 flex-col items-center px-4 py-10 lg:py-16">
      <section className="border-border bg-card rounded-ds-md flex w-full max-w-md flex-col items-center gap-4 border p-6 text-center">
        {photo ? (
          <SizedImg src={photo} size="card" alt="" className="rounded-ds-md aspect-[3/2] w-full object-cover" />
        ) : null}
        <h1 className="text-ds-title-2 font-semibold text-balance break-words">{t("guest.wallet.line", { place: name })}</h1>
        <p className="text-muted-foreground text-ds-subhead">{t("guest.wallet.soon")}</p>
        <Link
          href={href}
          className="bg-foreground text-background rounded-ds-md flex h-12 w-full items-center justify-center px-5 text-ds-callout font-semibold"
        >
          {t("guest.wallet.place")}
        </Link>
        {walletLink ? (
          <a href={walletLink} className="text-foreground text-ds-subhead font-semibold underline underline-offset-4">
            {t("guest.wallet.open")}
          </a>
        ) : null}
      </section>
    </div>
  );
}
