"use client";

import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { Clock, Info, Store, Wallet, X } from "lucide-react";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";
import { creditsHelp } from "../../lib/credits-help";
import { bonusAfterSec, bonusWaitSec, bonusWaitSpan, prepayRowWords } from "../../lib/offers";
import type { StandardVoucherKey } from "../../money-state";
import type { Checkout } from "./use-offer-checkout";
import { useModal } from "./use-modal";
import type { Product } from "./voucher-basket";
import { creditValue, pesos, priceValue, UNREAD } from "./voucher-money";

/** HOW IT WORKS BEHIND AN (i) (Pato, 2026-11-23, MESITA-4725: "don't
 *  overexplain there. just the boxes. then below or something an i icon to
 *  see explanation, but don't show that always"): one quiet 44px text button
 *  under the rows; a tap opens a centred window.
 *  THE ONLY (i) (Pato, 2026-11-23, MESITA-4804: "only one i in how it works.
 *  there display all the info, don't lose info"): the rows carry no (i);
 *  their deals and rules are in here. */
function HowItWorks({ title, lead, tab, menu, start, children }: { title: string; lead: string; tab: string; menu?: ReactNode; start?: boolean; children: ReactNode }) {
  const t = usePlaceProfileT();
  const [open, setOpen] = useState(false);
  const dialog = useModal<HTMLDivElement>(() => setOpen(false), open);
  const host = typeof document === "undefined" ? null : document.getElementById("mesita-app-card");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn("text-muted-foreground hover:text-foreground flex min-h-11 shrink-0 items-center gap-ds-sm px-1 text-ds-subhead font-semibold", start ? "self-start" : "self-center")}
        data-how-it-works={tab}
      >
        {/* CENTRED (Pato, 2026-11-23, MESITA-4779: "how it works button maybe be centered"). */}
        <Info className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden />
        {t("wordHowItWorks")}
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-ds-dim p-4")} onClick={() => setOpen(false)} data-how-it-works-dialog={tab}>
              <div
                ref={dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby={`how-${tab}-title`}
                className="bg-card flex max-h-full w-full max-w-md cursor-auto flex-col overflow-hidden rounded-ds-xl shadow-ds-float"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-card border-border flex h-14 shrink-0 items-center justify-between border-b pr-ds-xs pl-4">
                  <h2 id={`how-${tab}-title`} className="text-foreground text-ds-callout font-semibold">
                    {title}
                  </h2>
                  <button type="button" aria-label={t("wordClose")} onClick={() => setOpen(false)} className="text-foreground hover:bg-muted flex h-11 w-11 items-center justify-center rounded-ds-full transition">
                    <X className="h-6 w-6" strokeWidth={2.25} />
                  </button>
                </div>
                {menu}
                <div key={title} className="scrollbar-thin-dark flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
                  <p className="text-foreground text-ds-callout leading-snug" data-how-lead>
                    {lead}
                  </p>
                  {children}
                </div>
              </div>
            </div>,
            host ?? document.body,
          )
        : null}
    </>
  );
}

// ── THE EXPLANATIONS (Pato, 2026-11-24, MESITA-4881: "clearer … with
// illustrations too, beautiful clean design for all the explanations") ──
// One design for every explanation: one sentence, numbered scenes (a
// drawing with real numbers, a bold line, what happens), one closing line.
// No boxes inside boxes. The drawings are the app's own things: the pack,
// the Wallet's credit card, the clock.

const SCENE_TINT = { prepay: "bg-ds-buy-credits-wash" } as const;

function Scene({ n, tint, art, title, text }: { n: number; tint: keyof typeof SCENE_TINT; art: ReactNode; title: string; text: string }) {
  return (
    <li className="flex flex-col" data-how-scene={n}>
      <div className={cn("flex h-32 items-center justify-center gap-3 overflow-hidden rounded-ds-xl px-3", SCENE_TINT[tint])} aria-hidden>
        {art}
      </div>
      <h4 className="text-foreground mt-3 flex items-center gap-2 text-ds-body leading-tight font-semibold">
        <span className="bg-foreground text-background flex h-6 w-6 shrink-0 items-center justify-center rounded-ds-full text-ds-caption-1 font-semibold tabular-nums">{n}</span>
        {title}
      </h4>
      <p className="text-muted-foreground mt-1 text-ds-callout leading-snug">{text}</p>
    </li>
  );
}

function Scenes({ children, note }: { children: ReactNode; note: string }) {
  return (
    <>
      <ol className="mt-1 flex flex-col gap-6" data-how-steps>
        {children}
      </ol>
      <p className="text-muted-foreground border-border mt-3 border-t pt-4 text-ds-subhead leading-relaxed">{note}</p>
    </>
  );
}

/** IN PERSON ONLY, SAID FIRST (Pato, 2026-11-30, MESITA-5302: "super
 *  important to clarify that … credits is only for visits inside the
 *  restaurant … cannot be used in external delivery apps"): its own box at
 *  the top of every How it works, never a clause in the closing line. */
function InPersonNote() {
  const IN_PERSON = creditsHelp(usePlaceProfileLocale()).inPerson;
  return (
    <div className="bg-muted flex items-start gap-3 rounded-ds-xl p-4" data-how-in-person>
      <span className="bg-foreground text-background flex h-10 w-10 shrink-0 items-center justify-center rounded-ds-full" aria-hidden>
        <Store className="h-5 w-5" strokeWidth={2.25} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-foreground text-ds-callout leading-tight font-semibold">{IN_PERSON.title}</span>
        <span className="text-foreground text-ds-subhead leading-snug">{IN_PERSON.text}</span>
      </span>
    </div>
  );
}

/** HOW CREDITS WORK ON A LOYALTY CARD (Pato, 2026-11-30, MESITA-5302: "in
 *  the card at the bottom add a how it works section or button that opens a
 *  modal"): the Offers page's (i) button and window, with the in-person box
 *  and the rules from lib/credits-help, the one source. */
export function CreditsHowItWorks() {
  const t = usePlaceProfileT();
  const rules = creditsHelp(usePlaceProfileLocale()).rules;
  return (
    <HowItWorks tab="credits" title={t("creditsHowTitle")} lead={t("creditsHowLead")}>
      <InPersonNote />
      <ol className="mt-1 flex flex-col gap-4" data-how-steps>
        {rules.map((r, i) => (
          <li key={r.title} className="flex flex-col" data-how-rule={i + 1}>
            <h4 className="text-foreground flex items-center gap-2 text-ds-callout leading-tight font-semibold">
              <span className="bg-foreground text-background flex h-6 w-6 shrink-0 items-center justify-center rounded-ds-full text-ds-caption-1 font-semibold tabular-nums">{i + 1}</span>
              {r.title}
            </h4>
            <p className="text-muted-foreground mt-1 pl-8 text-ds-callout leading-snug">{r.text}</p>
          </li>
        ))}
      </ol>
    </HowItWorks>
  );
}

/** The guest's credit at the place: the Wallet's black card. */
function ArtCredit({ label, amount }: { label: string; amount: string }) {
  return (
    <span className="bg-foreground text-background flex h-[5.5rem] w-40 min-w-0 flex-col justify-between rounded-ds-xl px-4 py-3 shadow-ds-card">
      <span className="flex items-center justify-between text-ds-subhead">
        {label}
        <Wallet className="h-4 w-4" strokeWidth={2.25} />
      </span>
      <span className="text-ds-title-2 leading-none font-bold tabular-nums">{amount}</span>
    </span>
  );
}

function ArtClock({ text }: { text: string }) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span className="bg-card text-foreground flex h-14 w-14 items-center justify-center rounded-ds-full shadow-ds-card">
        <Clock className="h-7 w-7" strokeWidth={2} />
      </span>
      <span className="text-foreground text-ds-subhead font-semibold">{text}</span>
    </span>
  );
}

/** PREPAY'S HOW IT WORKS, FOUR STEPS, ONE OFFER AT A TIME (Pato, 2026-11-30,
 *  MESITA-5254: "use a top selector menu to see how it works ...
 *  Small, Medium, Big ... 1. Pay X 2. Get Y 3. Wait 3 hours 4. Get Z. It's
 *  four steps, not three, it's clearer"): a selector of this place's own
 *  offers on top, the middle one picked, and its numbers in the steps: pay,
 *  get what you paid, wait, get the bonus. Spending it is said in the
 *  closing line. */
export function PrepayHowItWorks({ products, co }: { products: Product[]; co: Checkout }) {
  const t = usePlaceProfileT();
  const locale = usePlaceProfileLocale();
  const { catalog, currency } = co;
  const shown = products.filter((x) => catalog[x.key]);
  const [picked, setPicked] = useState<StandardVoucherKey | null>(null);
  const p = shown.find((x) => x.key === picked) ?? shown[Math.floor((shown.length - 1) / 2)];
  if (!p) return null;
  const line = catalog[p.key];
  if (!line) return null;
  const pay = priceValue(line, currency);
  const get = creditValue(line, currency);
  const bonus = pesos(line.bonus_cents, currency);
  // "3 hours", in the guest's language (MESITA-5951); a bonus that lands at
  // once has no wait step.
  const wait = bonusWaitSpan(bonusAfterSec(line), locale);
  const hasBonus = line.bonus_cents > 0;
  const waits = hasBonus && bonusWaitSec(bonusAfterSec(line)) > 0;
  const scenes: { art: ReactNode; title: string; text: string }[] = [
    {
      art: (
        <>
          <span className="flex h-[5.5rem] w-[5.5rem] flex-col items-center justify-center gap-1 rounded-ds-xl bg-ds-buy-credits text-ds-on-buy-credits tabular-nums shadow-ds-card">
            <span className="text-ds-subhead leading-none font-semibold">{t(p.short)}</span>
            <span className="text-ds-title-2 leading-none font-bold">{prepayRowWords(line, currency, locale).pct ?? UNREAD}</span>
          </span>
          <span className="text-foreground text-ds-title-2 leading-tight font-bold tabular-nums">{t("payOnly", { pay })}</span>
        </>
      ),
      title: t("payOnly", { pay }),
      text: t("prepayStepPay"),
    },
    {
      art: <ArtCredit label={t("wordCredits")} amount={pay} />,
      title: t("wordGet", { pay }),
      text: t("prepayStepGet"),
    },
  ];
  if (waits) scenes.push({ art: <ArtClock text={wait} />, title: t("prepaySceneWait", { wait }), text: t("prepayStepWait") });
  if (hasBonus) {
    scenes.push({
      art: <ArtCredit label={t("wordCredits")} amount={get} />,
      title: t("wordGetMore", { bonus }),
      text: t("prepayStepBonus", { get, pay }),
    });
  }
  return (
    <HowItWorks
      tab="prepay"
      start
      title={t("prepayHowTitle")}
      lead={t("prepayHowLead")}
      menu={
        shown.length > 1 ? (
          <div role="tablist" aria-label={t("wordOffer")} className="border-border flex shrink-0 gap-2 border-b px-4 py-2" data-how-menu>
            {shown.map((x) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={x.key === p.key}
                onClick={() => setPicked(x.key)}
                className={cn(
                  "h-11 min-w-0 flex-1 truncate rounded-ds-lg px-1 text-ds-subhead font-semibold transition",
                  x.key === p.key ? "bg-foreground text-background" : "bg-muted text-foreground",
                )}
                data-how-pick={x.key}
              >
                {t(x.short)}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      <InPersonNote />
      <Scenes note={t("prepayHowNote")}>
        {scenes.map((sc, i) => (
          <Scene key={sc.title} n={i + 1} tint="prepay" art={sc.art} title={sc.title} text={sc.text} />
        ))}
      </Scenes>
    </HowItWorks>
  );
}
