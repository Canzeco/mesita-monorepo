"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { clockTime } from "@mesita/place-profile/lib/money";
import { CheckIcon, GiftIcon, InfoIcon } from "@/components/icons";
import { useT } from "@/i18n/I18nProvider";
import { giveReward, type RewardAnswer, scanCard } from "@/lib/reward-api";
import { rewardView } from "@/lib/reward-view";

// THE SCAN ITSELF COUNTS (Pato): opening a guest's card counts today's visit,
// with no tap. The one button is Given, on a full card.
//
// ONE READ PER SCAN. The page asks only once it is on screen, so a browser
// that loads it ahead counts nothing. After an answer that trying again can't
// change, the code leaves the address bar: a reload lands on /card and asks
// for a new scan. A scan always counts, on a tab that read this card before
// too.

const SLOW_MS = 5_000;
/** Given can't be hit by the tap that opened the page. */
const ARM_MS = 800;
const MARK = { ink: CheckIcon, fill: InfoIcon, pink: GiftIcon, plain: null } as const;

export function CardScreen({ code }: { code: string }) {
  const t = useT();
  const lng = useTranslation().i18n.language;
  const [answer, setAnswer] = useState<RewardAnswer | null>(null);
  const [slow, setSlow] = useState(false);
  const [armed, setArmed] = useState(false);
  const [giving, setGiving] = useState(false);
  // Given's lost or failed answer, over the full card it leaves standing.
  const [giveError, setGiveError] = useState<string | null>(null);
  const asked = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);

  const scan = useCallback(async () => {
    if (asked.current) return;
    asked.current = true;
    const a = await scanCard(code);
    asked.current = rewardView(a)?.button !== "again";
    if (asked.current) window.history.replaceState(null, "", "/card");
    setAnswer(a);
  }, [code]);

  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onShow);
      void scan();
    };
    document.addEventListener("visibilitychange", onShow);
    onShow();
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [scan]);

  useEffect(() => {
    if (answer) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [answer]);

  // The answer is read out and holds the focus.
  useEffect(() => {
    if (!answer) return;
    title.current?.focus();
    const timer = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(timer);
  }, [answer]);

  if (!answer) {
    const label = t(slow ? "reward.still" : "reward.counting");
    return (
      <main className="proof">
        <div className="bone rw-wait" aria-hidden />
        <p className="proof-line" role="status">
          {label}
        </p>
      </main>
    );
  }

  const view = rewardView(answer);
  const card = answer.kind === "card" ? answer.card : null;

  function again() {
    setSlow(false);
    setArmed(false);
    setAnswer(null);
    void scan();
  }

  async function given() {
    if (!card || giving) return;
    setGiving(true);
    setGiveError(null);
    const a = await giveReward(code, card.cycle);
    setGiving(false);
    // The card is still full and still owed: the same button asks again.
    if (rewardView(a)?.button === "again") return setGiveError(t(a.kind === "offline" ? "common.unreachableTap" : "reward.failed.title"));
    setAnswer(a);
  }

  if (view === null || view.box === "plain") {
    return (
      <main className="proof">
        <h1 ref={title} tabIndex={-1} role="alert" className="rw-title">
          {view ? t(`reward.${view.words}.title`) : answer.kind === "refused" ? answer.error : ""}
        </h1>
        {view ? <Line words={view.words} /> : null}
        {view?.button === "again" ? (
          <button type="button" onClick={again}>
            Try again
          </button>
        ) : null}
      </main>
    );
  }

  const Mark = MARK[view.box];
  const count = card ? { visits: card.visits, total: card.visits_to_fill } : null;
  const time = card?.given_at ? clockTime(card.given_at, undefined, lng) : "";
  return (
    <main className="wp">
      <header className="wp-head">
        <div className="wp-who">
          <span>Mesita Service{card?.place.name ? ` · ${card.place.name}` : ""}</span>
          <b>Rewards</b>
        </div>
      </header>
      <section className={`rw-box rw-${view.box}`}>
        <h1 ref={title} tabIndex={-1} role="status" className="rw-title">
          {Mark ? <Mark className="rw-mark" /> : null}
          {t(`reward.${view.words}.title`, { time })}
        </h1>
        {card ? <p className="rw-name">{card.guest.first_name ?? t("reward.guest")}</p> : null}
        {view.count && count ? <p className="rw-count">{t("reward.count", count)}</p> : null}
        {view.button === "given" ? <p className="rw-reward">{card?.reward_line ?? t("reward.noLine")}</p> : null}
        <Line words={view.words} count={count} />
        {view.button === "given" ? (
          <>
            {giveError ? (
              <p className="rw-error" role="alert">
                {giveError}
              </p>
            ) : null}
            <button type="button" disabled={!armed || giving} onClick={() => void given()}>
              Given
            </button>
          </>
        ) : null}
      </section>
    </main>
  );
}

/** The words' second sentence, when they have one. */
function Line({ words, count }: { words: string; count?: { visits: number; total: number } | null }) {
  const t = useT();
  const text = t(`reward.${words}.line`, { defaultValue: "", ...count });
  return text ? <p className="rw-line">{text}</p> : null;
}

export function ScanAgain() {
  const t = useT();
  return (
    <main className="proof">
      <h1 className="rw-title">{t("reward.scanAgain.title")}</h1>
    </main>
  );
}
