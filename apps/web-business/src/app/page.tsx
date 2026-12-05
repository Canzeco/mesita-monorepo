import Image from "next/image";
import { redirect } from "next/navigation";
import { Outfit } from "next/font/google";
import { createServerSupabase } from "@/lib/supabase/server";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { getServerT } from "@/i18n/server";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { safeNextPath } from "@/lib/safe-next";

// The Business app's front door, a landing before sign-in (Pato, MESITA-3663:
// "generate also the pre-auth landing for the business console"). Google
// accounts only (Pato, 2026-11-02, MESITA-3105): owners and Mesita staff both
// sign in with Google, and every business-* door refuses any other
// session (`google_only`).
//
//   no session → the landing, its buttons all Google sign-in.
//   session    → /auth/post-signin, which routes to the place or the claim.
//
// `next` (a deep link, e.g. the consumer app's "Is this your business?") is
// parked in a short cookie by the edge wall, because the OAuth callback
// cannot carry it.
//
// THE HEADLINE IS MESITA'S OWN. Pato asked for inKind Capital's slogan
// ("Capital that comes with customers"); that line is a competitor's own
// headline, so the page says the same idea in its own words. Every claim
// is one the product makes today: guests prepay with a bonus, the payment
// goes to the place's own Stripe account, the credit spends only there.
//
// THE WAY IN (MESITA-5769): the page says what happens after the button.
// "Getting started" lists the three steps every later screen counts
// (OnboardingSteps): sign in, find your place, prove it's yours. The hero's
// button and the getting-started button are the same Google sign-in, so
// both say "Sign in with Google"; the header's is the short "Sign in" that
// fits beside the wordmark at 375 px. Sentences come from the catalogs
// (signin.*); buttons stay English.

export const dynamic = "force-dynamic";

// The word "Mesita" in Outfit, as the console's rail and the consumer app
// write it; the headline in its heaviest cut.
const display = Outfit({ subsets: ["latin"], weight: ["700", "800"] });

const ERROR_KEYS: Record<string, string> = {
  oauth_failed: "signin.errorOauthFailed",
  google_only: "signin.errorGoogleOnly",
};

const HOW = [
  { title: "signin.howPrepayTitle", body: "signin.howPrepayBody" },
  { title: "signin.howPaidTitle", body: "signin.howPaidBody" },
  { title: "signin.howBackTitle", body: "signin.howBackBody" },
] as const;

const START = [
  { title: "onboarding.signIn", body: "signin.startSignInBody" },
  { title: "onboarding.find", body: "signin.startFindBody" },
  { title: "onboarding.prove", body: "signin.startProveBody" },
] as const;

const WRAP = "mx-auto w-full max-w-[1240px] px-5 sm:px-8";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect(next ? `/auth/post-signin?next=${encodeURIComponent(next)}` : "/auth/post-signin");

  const t = await getServerT();
  const errorKey = params.error ? ERROR_KEYS[params.error] : null;

  return (
    <div className="bg-background text-foreground min-h-dvh">
      <header className="bg-black text-white">
        <div className={`${WRAP} flex items-center justify-between gap-4 py-4`}>
          <span className="flex items-center gap-2.5" title="Mesita Beta">
            <MesitaMark className="h-7 w-7" />
            {/* The generated Beta tag beside the word (MESITA-5741), at
                every width: at 375 px "for places" and "How it works" are
                already hidden, so the tag fits beside the sign-in button. */}
            <span className={`${display.className} text-2xl leading-none tracking-[-0.03em] whitespace-nowrap`}>
              Mesita
              <MesitaBetaTag />
            </span>
            <span className="ml-1 hidden border-l border-white/25 pl-2.5 text-sm text-white/65 sm:inline">
              {t("signin.forPlaces")}
            </span>
          </span>
          <nav className="flex items-center gap-6 text-sm font-medium">
            <a href="#how" className="hidden text-white/85 hover:text-white sm:inline">
              How it works
            </a>
            <div className="w-auto">
              <GoogleSignInButton label="Sign in" className="h-10 bg-white px-5 text-black hover:bg-white/90" />
            </div>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden bg-black text-white">
        <Image
          src="/landing/terrace.jpg"
          alt={t("signin.photoAlt")}
          fill
          priority
          sizes="100vw"
          className="object-cover object-[center_42%]"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(90deg,rgba(0,0,0,.82)_0%,rgba(0,0,0,.6)_45%,rgba(0,0,0,.15)_100%),linear-gradient(0deg,rgba(0,0,0,.55),transparent_40%)]"
        />
        <div className={`${WRAP} relative py-16 sm:py-28 lg:py-36`}>
          <h1
            className={`${display.className} max-w-[11ch] text-[clamp(44px,7.4vw,104px)] leading-[0.92] font-extrabold tracking-[-0.035em] uppercase`}
          >
            {t("signin.heroLead")} <span className="text-emerald-400">{t("signin.heroTail")}</span>
          </h1>
          <p className="mt-7 mb-9 max-w-[46ch] text-lg leading-relaxed text-white/90 sm:text-xl">{t("signin.heroBody")}</p>
          {errorKey ? (
            <p role="alert" className={`${ERROR_BOX_CLASS} mb-5 max-w-md text-sm leading-relaxed`}>
              {t(errorKey)}
            </p>
          ) : null}
          <div className="flex flex-wrap items-start gap-3.5">
            <div className="w-full max-w-xs sm:w-auto">
              <GoogleSignInButton className="h-14 w-full bg-white px-7 text-base text-black hover:bg-white/90 sm:w-auto" />
            </div>
            <a
              href="#start"
              className="inline-flex h-14 w-full max-w-xs items-center justify-center rounded-full px-7 text-base font-semibold text-white ring-2 ring-white/55 transition ring-inset hover:bg-white/10 sm:w-auto"
            >
              See how it works
            </a>
          </div>
          <p className="mt-6 text-sm text-white/70">{t("signin.reassure")}</p>
        </div>
      </section>

      <section id="how" className={`${WRAP} scroll-mt-4 py-16 sm:py-24`}>
        <p className="type-eyebrow text-muted-foreground mb-3">{t("signin.howEyebrow")}</p>
        <h2
          className={`${display.className} mb-10 max-w-[20ch] text-[clamp(30px,3.6vw,48px)] leading-[1.05] font-bold tracking-[-0.03em] text-balance`}
        >
          {t("signin.howTitle")}
        </h2>
        <ol className="border-foreground grid grid-cols-1 border-t-2 md:grid-cols-3">
          {HOW.map((step, i) => (
            <li
              key={step.title}
              className="border-border flex flex-col gap-2.5 py-6 not-first:border-t md:pr-7 md:not-first:border-t-0 md:not-first:border-l md:not-first:pl-7"
            >
              <span className={`${display.className} text-muted-foreground text-sm font-bold tabular-nums`}>{i + 1}</span>
              <h3 className={`${display.className} text-xl font-bold tracking-[-0.02em]`}>{t(step.title)}</h3>
              <p className="text-muted-foreground leading-relaxed">{t(step.body)}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Getting started (MESITA-5769): what the owner does after the button,
          in the three steps the console then counts on every screen. */}
      <section id="start" className="bg-muted scroll-mt-4">
        <div className={`${WRAP} py-14 sm:py-20`}>
          <p className="type-eyebrow text-muted-foreground mb-3">{t("signin.startEyebrow")}</p>
          <h2
            className={`${display.className} mb-8 max-w-[22ch] text-[clamp(26px,3vw,40px)] leading-[1.05] font-bold tracking-[-0.03em] text-balance`}
          >
            {t("signin.startTitle")}
          </h2>
          <ol className="mb-10 grid grid-cols-1 gap-3 md:grid-cols-3">
            {START.map((step, i) => (
              <li key={step.title} className="bg-card flex gap-4 rounded-2xl p-5">
                <span
                  className={`${display.className} bg-foreground text-background flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums`}
                  aria-hidden
                >
                  {i + 1}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-semibold tracking-tight">{t(step.title)}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{t(step.body)}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-5">
            <p className={`${display.className} max-w-[30ch] text-[clamp(20px,2.2vw,26px)] leading-tight font-bold tracking-[-0.02em]`}>
              {t("signin.startAfter")}
            </p>
            <div className="w-full max-w-xs sm:w-auto">
              <GoogleSignInButton className="bg-foreground text-background h-13 w-full px-7 text-base hover:opacity-90 sm:w-auto" />
            </div>
          </div>
        </div>
      </section>

      <footer className={`${WRAP} text-muted-foreground flex flex-wrap justify-between gap-3 py-7 text-xs`}>
        <span>{t("signin.madeIn")}</span>
        <span>{t("signin.googleOnly")}</span>
      </footer>
    </div>
  );
}
