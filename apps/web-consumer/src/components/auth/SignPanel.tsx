import { cache } from "react";
import type { Metadata, ResolvingMetadata } from "next";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  GIFT_PREVIEW_PAGE_TIMEOUT_MS,
  giftLine,
  giftMetadata,
} from "@/lib/gift-link-card";
import { createServerSupabase } from "@/lib/supabase/server";
import { appleSignInOn } from "@/lib/auth-providers";
import {
  consumerAuthDestination,
  giftTokenFromNext,
  payPlaceFromNext,
} from "@/lib/auth-redirect";
import { apiGetGiftPreview, apiGetPayPlaceName } from "@/lib/api/auth";
import { signIntentFromNext } from "@/lib/sign-intent";
import { CoverAuthLayout } from "./CoverAuthLayout";
import { SignOptions } from "./SignOptions";
import { SignWords } from "./SignWords";

// THE SIGNED-OUT SIGN PANEL (MESITA-6046): Apple, Google or phone
// (SignOptions, MESITA-5404) on the cover photo, the headline read from
// `next`. One panel for the two pages a signed-out guest signs in on:
// /sign, and `/` while ANONYMOUS_BROWSE is off (the wall then takes /sign
// too, so `/` renders this itself instead of sending the guest on).

// A FRIEND'S GIFT LINK (MESITA-4229). A signed-out friend who taps
// /wallet/gift/<token> lands with `?next=`, and so does the crawler that
// draws the link's card in WhatsApp: the page and the card say what the
// link holds. One read per request (cache) serves the page and its
// metadata; any failure is the plain sign-in.
const readGift = cache(async (next: string | null) => {
  const token = giftTokenFromNext(next ?? undefined);
  if (!token) return null;
  const preview = await apiGetGiftPreview(
    await createServerSupabase(),
    token,
    GIFT_PREVIEW_PAGE_TIMEOUT_MS,
  );
  if (!preview) return null;
  const amount = moneyLabel(preview.amount_cents, preview.currency);
  return {
    line: giftLine(amount, preview.placeName, preview.claimed),
    // The line's parts, for the page to say in the sign-in language
    // (MESITA-5819); `line` stays English, the link card's.
    amount,
    placeName: preview.placeName,
    // A claimed link says so (MESITA-4367).
    claimed: preview.claimed,
    // The link's card (MESITA-4363): the gift's token and its sender.
    token,
    senderName: preview.senderName,
  };
});

/** The link tags of a page a gift link lands on: the gift's card, or the
 *  parent's tags when `next` holds no gift. */
export async function signPanelMetadata(
  next: string | null,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const gift = await readGift(next);
  if (!gift) return {};
  const { openGraph, twitter } = await parent;
  return giftMetadata(gift, { openGraph, twitter });
}

/** `next` is already a safe path (safeNextPath). Pay QR and gift links keep
 *  their own lines. */
export async function SignPanel({
  supabase,
  next,
  oauthFailed,
}: {
  supabase: Awaited<ReturnType<typeof createServerSupabase>>;
  next: string | null;
  oauthFailed: boolean;
}) {
  // The Pay QR door (MESITA-3526): a table QR's `/pay?place=<id>` names the
  // place. A failed or empty read keeps the plain title; sign-in never waits
  // on it to work.
  const payPlaceId = payPlaceFromNext(next);
  const payPlaceName = payPlaceId
    ? await apiGetPayPlaceName(supabase, payPlaceId).catch(() => null)
    : null;
  const gift = payPlaceName ? null : await readGift(next);
  const intent = signIntentFromNext(next);

  return (
    <CoverAuthLayout
      // IN THE SIGN-IN LANGUAGE (MESITA-5819): each line is a catalog key
      // SignWords reads, the guest's language in the shell, else the
      // browser's. "Pay" stays English (the glossary).
      headline={
        payPlaceName ? (
          <SignWords k="signIn.payHeadline" values={{ place: payPlaceName }} />
        ) : gift ? (
          <SignWords k="signIn.gift.headline" />
        ) : (
          <SignWords k={intent.headlineKey} />
        )
      }
      title={
        payPlaceName ? (
          <SignWords k="signIn.payTitle" values={{ place: payPlaceName }} />
        ) : gift ? (
          <SignWords
            k={`signIn.gift.${gift.claimed ? "claimed" : "open"}${gift.placeName ? "" : "NoPlace"}`}
            values={{ amount: gift.amount, place: gift.placeName ?? "" }}
          />
        ) : (
          <SignWords k={intent.titleKey ?? "signIn.valueLine"} />
        )
      }
      footer={<SignWords k="signIn.terms" />}
    >
      <SignOptions
        redirectAfter={consumerAuthDestination(next ?? undefined)}
        next={next}
        oauthFailed={oauthFailed}
        appleOn={await appleSignInOn()}
      />
    </CoverAuthLayout>
  );
}
