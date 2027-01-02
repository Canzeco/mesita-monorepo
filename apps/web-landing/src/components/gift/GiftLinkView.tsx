"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import type { GiftView } from "@/lib/gift-view";
import { GiftCardFace } from "./GiftCardFace";

// A FRIEND'S GIFT ON THE WEB (MESITA-6439): the phone's signed-out gift
// preview (apps/mobile gift-claim-screen.tsx, SignedOutPreview), read-only.
// The card, who sent it, the status pill, the line; for an open gift the one
// button, Get the app to take it (to /app), the line "After installing, open
// this link again." and the mesita:// hand-off for a phone that has the app.
// Nothing can be taken here. Taken back, gone and error show no amount and
// no place.

type GiftLinkData = {
  view: GiftView;
  placeName: string | null;
  placePhoto: string | null;
  senderName: string | null;
  /** mesita://g/<token>, for a phone with the app; null when the token is
   *  not a path the app reads. */
  appLink: string | null;
};

/** The ticket catalog's colours (docs/gifts/ticket.md): Sent amber,
 *  Received green, Taken back grey. The words stay English in every
 *  language. */
const PILL: Record<"Sent" | "Received" | "Taken back", string> = {
  Sent: "bg-amber-100 text-amber-900",
  Received: "bg-emerald-100 text-emerald-900",
  "Taken back": "bg-muted text-muted-foreground",
};

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="guest-web bg-background flex flex-1 flex-col items-center px-4 py-10 lg:py-16"
      data-gift-link
    >
      <section className="border-border bg-card rounded-ds-md flex w-full max-w-md flex-col items-center gap-4 border p-6 text-center">
        {children}
      </section>
    </div>
  );
}

export function GiftLinkView({
  view,
  placeName,
  placePhoto,
  senderName,
  appLink,
}: GiftLinkData) {
  const t = useT();

  if (view.state === "gone") {
    return (
      <Frame>
        <p className="text-ds-callout" data-gift-state="gone">
          {t("guest.gift.gone")}
        </p>
      </Frame>
    );
  }

  if (view.state === "taken_back") {
    return (
      <Frame>
        <span
          className={`rounded-full px-3 py-1 text-ds-caption-1 font-semibold ${PILL[view.statusWord]}`}
          data-gift-state="taken_back"
        >
          {view.statusWord}
        </span>
        <p className="text-muted-foreground text-ds-subhead">
          {t("guest.gift.takenBack")}
        </p>
      </Frame>
    );
  }

  if (view.state === "error") {
    return (
      <Frame>
        <h1
          className="text-ds-body font-semibold"
          data-gift-state="error"
        >
          {t("guest.gift.failed")}
        </h1>
        <p className="text-muted-foreground text-ds-subhead">
          {t("guest.gift.failedBody")}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="border-border text-foreground rounded-ds-md border px-5 py-3 text-ds-subhead font-semibold"
        >
          {t("guest.gift.retry")}
        </button>
      </Frame>
    );
  }

  const amount = view.amountLabel;
  const claimed = view.state === "claimed";
  const line = claimed
    ? placeName
      ? t("guest.gift.claimed", { amount, place: placeName })
      : t("guest.gift.claimedNoPlace", { amount })
    : placeName
      ? t("guest.gift.open", { amount, place: placeName })
      : t("guest.gift.openNoPlace", { amount });

  return (
    <Frame>
      <GiftCardFace
        name={placeName ?? "Mesita"}
        photo={placePhoto}
        amount={amount}
        claimed={claimed}
      />
      <p className="text-ds-callout font-semibold">
        {senderName
          ? t("guest.gift.from", { name: senderName })
          : t("guest.gift.fromFriend")}
      </p>
      <span
        className={`rounded-full px-3 py-1 text-ds-caption-1 font-semibold ${PILL[view.statusWord]}`}
        data-gift-state={view.state}
      >
        {view.statusWord}
      </span>
      <p className="text-muted-foreground text-ds-subhead">{line}</p>
      {view.canTake && view.takeHref ? (
        <>
          <Link
            href={view.takeHref}
            className="bg-foreground text-background rounded-ds-md flex h-12 w-full items-center justify-center px-5 text-ds-callout font-semibold"
            data-gift-take
          >
            {t("guest.gift.take")}
          </Link>
          <p className="text-muted-foreground text-ds-subhead">
            {t("guest.gift.after")}
          </p>
          {appLink ? (
            <a
              href={appLink}
              className="text-foreground text-ds-subhead font-semibold underline underline-offset-4"
            >
              {t("guest.gift.openInApp")}
            </a>
          ) : null}
        </>
      ) : null}
    </Frame>
  );
}
