import { cache } from "react";
import type { Metadata, ResolvingMetadata } from "next";
import { GIFT_PREVIEW_PAGE_TIMEOUT_MS, giftLine, giftMetadata } from "@/lib/gift-link-card";
import { redirect } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { createServerSupabase } from "@/lib/supabase/server";
import { SignOptions } from "@/components/auth/SignOptions";
import { SignWords } from "@/components/auth/SignWords";
import { appleSignInOn } from "@/lib/auth-providers";
import { CoverAuthLayout } from "@/components/auth/CoverAuthLayout";
import {
  OnboardForm,
  type OnboardInitialValues,
} from "@/app/onboard/OnboardForm";
import { googleNameOf } from "@/app/onboard/onboard-draft";
import {
  consumerAuthDestination,
  giftTokenFromNext,
  payPlaceFromNext,
  safeNextPath,
} from "@/lib/auth-redirect";
import { apiGetGiftPreview, apiGetPayPlaceName } from "@/lib/api/auth";
import { apiFetchConsumerProfile } from "@/lib/api/profile";
import { birthYearOf, consumerCanBrowse } from "@/lib/consumer-onboarding";
import { href } from "@/lib/routes/href";
import { signIntentFromNext } from "@/lib/sign-intent";
import { isTransientAuthError } from "@/lib/stale-session";
import { errMsg } from "@/lib/utils";

// THE SIGN TAB (MESITA-4246, Pato 2026-11-17: "ya que le picas sign, ahí se
// crea la cuenta, o sea, en esa misma página y dejas el menú abajo
// mostrado"). One page, the bar showing under it, three states decided
// here on the server (the proxy cannot see onboarding):
//
//   no session              → Apple, Google or phone (SignOptions, MESITA-5404)
//   signed in, not onboarded → the onboarding form
//   onboarded               → `next`, or Me
//
// It replaces `/` as the sign-in page: a signed-out `/` opens Home now. The
// headline says why the visitor is here, read from `next` (sign-intent.ts),
// and a friend's gift link keeps its card (MESITA-4229).

export const dynamic = "force-dynamic";

type Params = { searchParams: Promise<{ next?: string; error?: string }> };

// A friend's gift link: one read per request serves the page and its
// metadata; a failure is the plain Sign.
const readGift = cache(async (next: string | undefined) => {
  const token = giftTokenFromNext(next);
  if (!token) return null;
  const preview = await apiGetGiftPreview(await createServerSupabase(), token, GIFT_PREVIEW_PAGE_TIMEOUT_MS);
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

export async function generateMetadata(
  { searchParams }: Params,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const gift = await readGift((await searchParams).next);
  if (!gift) return {};
  const { openGraph, twitter } = await parent;
  return giftMetadata(gift, { openGraph, twitter });
}

export default async function SignPage({ searchParams }: Params) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (!user && isTransientAuthError(userError)) throw userError;

  if (user && !user.is_anonymous) {
    // A failed profile read is not "not onboarded" (MESITA-4246, E12): a
    // retry, never the form, so an onboarded guest cannot overwrite their
    // profile on a bad read.
    let onboarded = false;
    let initial: OnboardInitialValues | undefined;
    let failed = false;
    try {
      const { consumer: profile } = await apiFetchConsumerProfile(supabase);
      onboarded = consumerCanBrowse(profile);
      initial = {
        firstName: profile.first_name?.trim() ?? "",
        lastName: profile.last_name?.trim() ?? "",
        birthYear: birthYearOf(profile),
        sex: profile.sex ?? "",
      };
    } catch (err) {
      console.error(
        "[consumer/sign] consumer-get-profile:",
        errMsg(err, "profile fetch failed"),
      );
      failed = true;
    }
    if (onboarded) redirect(next ?? href("me"));
    if (failed) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-foreground text-base font-semibold">
            <SignWords k="signIn.accountFailed" />
          </p>
          <a
            href={
              params.next
                ? `${href("sign")}?next=${encodeURIComponent(next ?? "")}`
                : href("sign")
            }
            className="text-foreground min-h-11 font-semibold underline underline-offset-2"
          >
            Try again
          </a>
        </div>
      );
    }
    const identity = user.phone ? `+${user.phone.replace(/\D/g, "")}` : user.email || null;
    // The four onboarding steps (MESITA-5299) on the sign-in screen's dark
    // ground (MESITA-5298); the identity line and Sign out live in the form.
    return (
      <div className="scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#0a0a0a] text-white">
        <OnboardForm
          initial={initial}
          next={next}
          signInPhone={user.phone ? `+${user.phone.replace(/\D/g, "")}` : null}
          userId={user.id}
          googleName={googleNameOf(user.user_metadata)}
          identity={identity}
        />
      </div>
    );
  }

  // The phone step. Pay QR and gift links keep the lines they had on `/`.
  const payPlaceId = payPlaceFromNext(next);
  const payPlaceName = payPlaceId
    ? await apiGetPayPlaceName(supabase, payPlaceId).catch(() => null)
    : null;
  const gift = payPlaceName ? null : await readGift(next ?? undefined);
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
        oauthFailed={params.error === "oauth"}
        appleOn={await appleSignInOn()}
      />
    </CoverAuthLayout>
  );
}
