"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { Skeleton } from "@/components/shared";
import { Panel, PanelHeading } from "@/components/shared/Panel";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { useT } from "@/i18n/useT";
import { signHref } from "@/lib/anonymous";
import {
  usePartnerStanding,
  type PartnerStandingView,
} from "@/lib/use-partner-standing";
import { useViewer } from "@/lib/identity-context";
import { href } from "@/lib/routes/href";
import { PARTNERS_HOST } from "@/lib/routes/map";

// ME › PARTNERS (Pato, 2026-12-04, Genesis I4, MESITA-5790: "It opens a short
// page that explains the program: bring new restaurants to Mesita and earn
// 30%. Default name of the box: Partners, with copy aimed at influencers").
//
// TWO PANELS (Pato, 2026-12-06, MESITA-6270, the design review's D1-D7):
//
//   ┌ Deal ─────────────────────┐   status first (Opening soon pill, D2),
//   │ (Opening soon)            │   the deal said once: the headline, 10% |
//   │ Bring restaurants … 30%.  │   30% split by a hairline, never a box in
//   │ The place saves | You earn│   a box (D5), and one worked example at
//   │ 10%             | 30%     │   Max's real list price (D1)
//   │ A place buys Max …        │
//   └───────────────────────────┘
//   [ Your code · Copy ]            only when the program is on and the
//   ┌ How it works ─────────────┐   guest holds a live code (D7)
//   │ ① ② ③  fine print         │
//   └───────────────────────────┘
//   [ Join on partners.mesita.ai ]  only when the program is on (D7)
//
// The deal and the steps never change, so they draw at once (D3): only the
// status spot waits on consumer-partner-get, a pill-shaped bone while it
// loads and "Couldn't check · Try again" when it fails. The numbers are the
// program's (spec I1); the server applies them. While genesis_partners is off
// nothing links out, no code is made and nothing reaches Stripe (MESITA-6268).

/** "Partners" stays English in every language (the glossary). */
const TITLE = "Partners";

/** The partner console, opened in a new tab: it is another site. */
export const PARTNERS_URL = `https://${PARTNERS_HOST}`;

/** The worked example's plan: Max, a year, US$999 (the server's
 *  REFILL_PACK_CENTS, _shared/premier). A code takes 10% off, rounded half
 *  up like the server; the partner earns 30% of what the place pays. */
const EXAMPLE_LIST_CENTS = 99_900;
const exampleCents = () => {
  const pays = Math.round(EXAMPLE_LIST_CENTS * 0.9);
  return { list: EXAMPLE_LIST_CENTS, pays, earn: Math.round(pays * 0.3) };
};

/** US$999 or US$899.10: cents only when there are some. Pure. */
export function usd(cents: number): string {
  const whole = cents % 100 === 0;
  return `US$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}

/** /me/partners: signed out goes to the sign-in and back here. */
export function PartnersPage() {
  const router = useRouter();
  const viewer = useViewer();
  const here = href("mePartners");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const standing = usePartnerStanding(viewer !== "anonymous");

  return (
    <MeScreen title={TITLE}>
      <PartnersBody standing={standing} />
    </MeScreen>
  );
}

/** The page's body for one standing; the loading fallback draws it too. */
function PartnersBody({ standing }: { standing: PartnerStandingView }) {
  const t = useT();
  const on = standing.kind === "on";
  const ex = exampleCents();
  return (
    <div className="flex flex-col gap-4">
      <Panel data-partners-deal>
        <div className="px-4 pt-4 pb-4">
          {on ? null : <StatusSpot standing={standing} />}
          <PanelHeading>{t("mePartners.headline")}</PanelHeading>
        </div>
        <dl className="border-border divide-border grid grid-cols-2 divide-x border-t">
          <div className="px-4 py-3">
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
          <div className="px-4 py-3">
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
        <p
          className="border-border text-muted-foreground border-t px-4 py-3 text-sm"
          data-partners-example
        >
          {t("mePartners.example", {
            price: usd(ex.list),
            pays: usd(ex.pays),
            earn: usd(ex.earn),
          })}
        </p>
      </Panel>

      {on && standing.code ? <LiveCode code={standing.code} /> : null}

      <Panel title={t("mePartners.howTitle")}>
        <ol className="flex flex-col gap-2 px-4 pt-3">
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
        <p className="text-muted-foreground px-4 pt-3 pb-4 text-xs">
          {t("mePartners.fineprint")}
        </p>
      </Panel>

      {on ? (
        <a
          href={PARTNERS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-foreground text-paper flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98]"
          data-partners-open
        >
          {standing.code ? t("mePartners.openConsole") : t("mePartners.join")}
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </a>
      ) : null}
    </div>
  );
}

/** The program's status above the headline while it is not on (D2, D3, D6):
 *  announced to screen readers; Try again is a 44px button. */
function StatusSpot({ standing }: { standing: PartnerStandingView }) {
  const t = useT();
  return (
    <div role="status" className="mb-3 flex min-h-6 items-center">
      {standing.kind === "loading" ? (
        <Skeleton className="h-6 w-28 rounded-full" />
      ) : standing.kind === "error" ? (
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-muted-foreground text-sm">
            {t("mePartners.checkFailed")}
          </span>
          <button
            type="button"
            onClick={standing.reload}
            className="border-border text-foreground min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold"
          >
            {t("mePartners.retry")}
          </button>
        </div>
      ) : (
        <span
          className="bg-muted text-foreground rounded-full px-2.5 py-1 text-xs font-semibold"
          data-partners-soon
        >
          {t("mePartners.opening")}
        </span>
      )}
    </div>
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
    <Panel title={t("mePartners.yourCode")}>
      <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-4">
        <span
          className="text-foreground min-w-0 truncate font-mono text-2xl font-bold tracking-wider"
          data-partners-code
        >
          {code}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="border-border text-foreground flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold"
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
    </Panel>
  );
}

/** /me/partners's route fallback: the real page with the status bone. */
export function PartnersSkeleton() {
  return (
    <MeScreen title={TITLE}>
      <PartnersBody standing={{ kind: "loading" }} />
      <p role="status" className="sr-only">
        Loading Partners
      </p>
    </MeScreen>
  );
}
