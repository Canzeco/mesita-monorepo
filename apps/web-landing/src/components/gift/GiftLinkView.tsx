"use client";

import { StatusBox, type StatusTone } from "@/components/ui/status-box";
import { buttonLook } from "@/components/ui/button";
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
const TONE: Record<"Sent" | "Received" | "Taken back", StatusTone> = {
  Sent: "amber",
  Received: "green",
  "Taken back": "grey",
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
        <StatusBox tone={TONE[view.statusWord]} data-gift-state="taken_back">
          {view.statusWord}
        </StatusBox>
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
          className={buttonLook("primary")}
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
      <StatusBox tone={TONE[view.statusWord]} data-gift-state={view.state}>
        {view.statusWord}
      </StatusBox>
      <p className="text-muted-foreground text-ds-subhead">{line}</p>
      {view.canTake && view.takeHref ? (
        <>
          <Link
            href={view.takeHref}
            className={buttonLook("primary", { full: true })}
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
              className={buttonLook("plain", { size: "small" })}
            >
              {t("guest.gift.openInApp")}
            </a>
          ) : null}
        </>
      ) : null}
    </Frame>
  );
}
