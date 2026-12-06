import type { Metadata, ResolvingMetadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { SignPanel, signPanelMetadata } from "@/components/auth/SignPanel";
import { SignWords } from "@/components/auth/SignWords";
import {
  OnboardForm,
  type OnboardInitialValues,
} from "@/app/onboard/OnboardForm";
import { googleNameOf } from "@/app/onboard/onboard-draft";
import { safeNextPath } from "@/lib/auth-redirect";
import { apiFetchConsumerProfile } from "@/lib/api/profile";
import { birthYearOf, consumerCanBrowse } from "@/lib/consumer-onboarding";
import { href } from "@/lib/routes/href";
import { isTransientAuthError } from "@/lib/stale-session";
import { errMsg } from "@/lib/utils";

// THE SIGN TAB (MESITA-4246, Pato 2026-11-17: "ya que le picas sign, ahí se
// crea la cuenta, o sea, en esa misma página y dejas el menú abajo
// mostrado"). One page, the bar showing under it, three states decided
// here on the server (the proxy cannot see onboarding):
//
//   no session              → Apple, Google or phone (SignPanel, MESITA-5404)
//   signed in, not onboarded → the onboarding form
//   onboarded               → `next`, or Me
//
// It replaces `/` as the sign-in page: a signed-out `/` opens Home now. The
// headline says why the visitor is here, read from `next` (sign-intent.ts),
// and a friend's gift link keeps its card (MESITA-4229).

export const dynamic = "force-dynamic";

type Params = { searchParams: Promise<{ next?: string; error?: string }> };

// A friend's gift link keeps its card (SignPanel).
export async function generateMetadata(
  { searchParams }: Params,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return signPanelMetadata(safeNextPath((await searchParams).next), parent);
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

  // The ways in (SignPanel, MESITA-6046: `/` renders the same panel while
  // ANONYMOUS_BROWSE is off).
  return (
    <SignPanel
      supabase={supabase}
      next={next}
      oauthFailed={params.error === "oauth"}
    />
  );
}
