"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Copy, HandCoins } from "lucide-react";
import { EmptyState, Skeleton } from "@/components/shared";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { useT } from "@/i18n/useT";
import { signHref } from "@/lib/anonymous";
import { usePartnerStanding } from "@/lib/use-partner-standing";
import { useViewer } from "@/lib/identity-context";
import { href } from "@/lib/routes/href";
import { PARTNERS_HOST } from "@/lib/routes/map";

// ME › PARTNERS (Pato, 2026-12-04, Genesis I4, MESITA-5790: "It opens a short
// page that explains the program: bring new restaurants to Mesita and earn
// 30%. Default name of the box: Partners, with copy aimed at influencers").
//
// One card that says the deal (the place gets 10% off with the partner's
// code; the partner earns 30% of what it pays), three plain steps, and one
// button out to partners.mesita.ai, where the partner connects Stripe and
// creates the code. A guest who already holds a live code sees it here with
// Copy. The numbers are the program's, stated by the spec (I1); the server
// applies them.
//
// EXPLAIN-ONLY WHILE OFF (Pato, 2026-12-06, MESITA-6268: "Explain-only
// box"). Me always shows the box now; while the server's genesis_partners is
// off the page still says the deal and the steps, and in place of the button
// a quiet note says the program opens soon. Nothing links out, no code is
// made and nothing reaches Stripe until the flag is on.

/** "Partners" stays English in every language (the glossary). */
const TITLE = "Partners";

/** The partner console, opened in a new tab: it is another site. */
export const PARTNERS_URL = `https://${PARTNERS_HOST}`;

const CARD = "border-border bg-card rounded-2xl border p-4";

/** /me/partners: signed out goes to the sign-in and back here. */
export function PartnersPage() {
  const router = useRouter();
  const viewer = useViewer();
  const t = useT();
  const here = href("mePartners");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const standing = usePartnerStanding(viewer !== "anonymous");

  return (
    <MeScreen title={TITLE}>
      {standing.kind === "error" ? (
        <EmptyState
          icon={HandCoins}
          title={t("mePartners.errorTitle")}
          description={t("mePartners.errorLine")}
          action={{ label: t("mePartners.retry"), onClick: standing.reload }}
        />
      ) : standing.kind === "loading" ? (
        <PartnersBodySkeleton />
      ) : (
        <div className="flex flex-col gap-3">
          <section className={CARD} aria-labelledby="me-partners-deal">
            <h2
              id="me-partners-deal"
              className="text-foreground text-lg font-bold tracking-tight"
            >
              {t("mePartners.headline")}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {t("mePartners.deal")}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2">
              <div className="bg-muted rounded-xl p-3">
                <dt className="text-muted-foreground text-xs">
                  {t("mePartners.placeGets")}
                </dt>
                <dd
                  className="text-foreground text-2xl font-bold"
                  data-partners-discount
                >
                  10%
                </dd>
              </div>
              <div className="bg-muted rounded-xl p-3">
                <dt className="text-muted-foreground text-xs">
                  {t("mePartners.youEarn")}
                </dt>
                <dd
                  className="text-foreground text-2xl font-bold"
                  data-partners-commission
                >
                  30%
                </dd>
              </div>
            </dl>
          </section>

          {standing.kind === "on" && standing.code ? (
            <LiveCode code={standing.code} />
          ) : null}

          <section className={CARD} aria-labelledby="me-partners-steps">
            <h2
              id="me-partners-steps"
              className="text-foreground text-sm font-bold"
            >
              {t("mePartners.howTitle")}
            </h2>
            <ol className="mt-2 flex flex-col gap-2">
              {(["stepStripe", "stepCode", "stepShare"] as const).map(
                (step, i) => (
                  <li key={step} className="flex items-start gap-3 text-sm">
                    <span
                      aria-hidden
                      className="bg-foreground text-paper flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                    >
                      {i + 1}
                    </span>
                    <span className="text-foreground pt-0.5">
                      {t(`mePartners.${step}`)}
                    </span>
                  </li>
                ),
              )}
            </ol>
            <p className="text-muted-foreground mt-3 text-xs">
              {t("mePartners.fineprint")}
            </p>
          </section>

          {standing.kind === "on" ? (
            <a
              href={PARTNERS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-foreground text-paper flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98]"
              data-partners-open
            >
              {standing.code
                ? t("mePartners.openConsole")
                : t("mePartners.join")}
              <ArrowUpRight className="h-4 w-4" aria-hidden />
            </a>
          ) : (
            <section
              className={`${CARD} flex items-start gap-3`}
              data-partners-soon
            >
              <HandCoins
                className="text-muted-foreground mt-0.5 h-5 w-5 shrink-0"
                aria-hidden
              />
              <div>
                <p className="text-foreground text-sm font-bold">
                  {t("mePartners.offTitle")}
                </p>
                <p className="text-muted-foreground mt-0.5 text-sm">
                  {t("mePartners.offLine")}
                </p>
              </div>
            </section>
          )}
        </div>
      )}
    </MeScreen>
  );
}

/** The partner's live code, large, with Copy (the console's CodeCard). */
function LiveCode({ code }: { code: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // No clipboard (an old browser or a denied permission): the code is on
      // screen to select by hand.
    }
  };
  return (
    <section className={CARD} aria-labelledby="me-partners-code">
      <h2
        id="me-partners-code"
        className="text-muted-foreground text-xs font-semibold"
      >
        {t("mePartners.yourCode")}
      </h2>
      <div className="mt-1 flex items-center justify-between gap-3">
        <span
          className="text-foreground min-w-0 truncate font-mono text-2xl font-bold tracking-wider"
          data-partners-code
        >
          {code}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="border-border text-foreground flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold"
          aria-live="polite"
        >
          {copied ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}
          {copied ? t("mePartners.copied") : t("mePartners.copy")}
        </button>
      </div>
    </section>
  );
}

/** The page's body while the read is out: the real cards, grey. */
function PartnersBodySkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className={CARD}>
        <Skeleton className="h-6 w-56 max-w-full rounded" />
        <Skeleton className="mt-2 h-4 w-full rounded" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
        </div>
      </div>
      <div className={CARD}>
        <Skeleton className="h-4 w-28 rounded" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="mt-3 h-5 w-full rounded" />
        ))}
      </div>
      <Skeleton className="h-12 rounded-2xl" />
    </div>
  );
}

/** /me/partners's route fallback. */
export function PartnersSkeleton() {
  return (
    <MeScreen title={TITLE}>
      <PartnersBodySkeleton />
      <p role="status" className="sr-only">
        Loading Partners
      </p>
    </MeScreen>
  );
}
