"use client";

import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { getCard, leaveCard, type Outcome, signOut } from "@/lib/api";
import type { Card, CardAnswer } from "@/lib/card";
import type { Missing } from "@/lib/enter";
import type { Wallet } from "@/lib/wallet";
import { type Note, NOTE_WORDS } from "@/lib/notes";
import { Credits } from "./Credits";
import { Details } from "./Details";
import { SignIn, useGoogle } from "./SignIn";
import { useCard } from "./useCard";
import { WalletButton } from "./WalletButton";

// One place's visits card on rewards.mesita.ai. The server says which state
// this is (docs/rewards/doors.md); each draws one thing to do, or none.

type Props = {
  placeId: string;
  first: CardAnswer;
  ask: Missing[];
  note: Note | null;
  refId: string | null;
  googleName: string;
  phoneOnly: boolean;
  embedded: boolean;
  /** The wallet this phone has, or null on a computer. */
  wallet: Wallet | null;
};

export function CardPage(p: Props) {
  const t = useT();
  const { answer, card, news, stale, lost, readNew, refresh } = useCard(p.placeId, p.first);
  const [ask, setAsk] = useState(p.ask);
  const [note, setNote] = useState<Note | null>(p.note);
  const [phoneOnly, setPhoneOnly] = useState(p.phoneOnly);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  // The server answered and the card's own read did not: ask only for the read.
  const [unread, setUnread] = useState(false);
  // Each way in that ended without a session starts the sign-in over.
  const [tries, setTries] = useState(0);
  const [mine, setMine] = useState(false);

  // The address said its one sentence; a reload starts clean.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", `/${p.placeId}`);
  }, [p.placeId]);

  /** What every way in, and every form, ends in. */
  async function entered(r: Outcome) {
    if (r.phoneOnly !== undefined) setPhoneOnly(r.phoneOnly);
    setAsk(r.outcome === "ask" ? (r.missing ?? []) : []);
    setNote(r.outcome === "closed" ? "closed" : r.outcome === "failed" ? "unsaved" : null);
    if (r.outcome === "joined") setFresh(true);
    setUnread(!(await readNew()));
    setTries((n) => n + 1);
  }
  async function press(run: () => Promise<unknown>) {
    setBusy(true);
    await run();
    setBusy(false);
  }

  const signIn = <SignIn key={tries} placeId={p.placeId} embedded={p.embedded} onDone={entered} />;
  const noteBox = note && (
    <Said key={note} alert={note !== "linked"} plain>
      {t(NOTE_WORDS[note])}
      {note === "google" && p.refId && <span className="foot"> {p.refId}</span>}
    </Said>
  );

  if (!card) {
    const failed = answer.read.kind === "failed" || unread;
    return (
      <main className="card">
        <h1>{t(failed ? "card.openFailed" : "card.none")}</h1>
        {!failed && noteBox}
        {failed && (
          <button type="button" className="go second" disabled={busy} onClick={() => void press(async () => setUnread(!(await refresh())))}>
            {t("button.again")}
          </button>
        )}
        {/* A full card is owed whatever the place switched off, so its guest can always reach it. */}
        {!failed && !answer.signedIn &&
          (mine || note ? signIn : (
            <button type="button" className="text" onClick={() => setMine(true)}>
              {t("button.have")}
            </button>
          ))}
        {!failed && answer.signedIn && <SignOut placeId={p.placeId} />}
      </main>
    );
  }

  if (card.state === "preview" || card.state === "left") {
    const kept = card.member?.visits ?? 0;
    return (
      <main className="card">
        <h1>{card.place.name}</h1>
        <Picture card={card} />
        <div className="stack">
          <p className="strong">{t("preview.fills", { total: card.member?.visits_to_fill ?? card.card.visits_to_fill })}</p>
          {card.card.reward_line && <p className="reward">{card.card.reward_line}</p>}
          {kept > 0 && <p className="sub soft">{t("preview.kept", { count: kept })}</p>}
        </div>
        {noteBox}
        {unread ? (
          <div className="actions">
            <p className="error" role="alert">{t("card.readFailed")}</p>
            <button type="button" className="go second" disabled={busy} onClick={() => void press(async () => setUnread(!(await refresh())))}>
              {t("button.refresh")}
            </button>
          </div>
        ) : !answer.signedIn ? (
          signIn
        ) : ask.length > 0 ? (
          <Details key={ask.join()} placeId={p.placeId} missing={ask} googleName={p.googleName} onDone={(r) => void entered(r)} />
        ) : (
          <div className="actions">
            <button type="button" className="go" disabled={busy} onClick={() => void press(async () => entered(await getCard(p.placeId)))}>
              {t(card.state === "left" ? "button.back" : "button.get")}
            </button>
            <p className="sub">{t("preview.sees")}</p>
          </div>
        )}
        {answer.signedIn && <SignOut placeId={p.placeId} />}
        {card.card.powered_by && <p className="foot">{t("card.powered")}</p>}
      </main>
    );
  }

  const m = card.member;
  if (!m) return null;
  const kept = card.state === "place_off" ? "card.placeOff" : card.state === "paused" ? "card.paused" : null;
  return (
    <main className="card">
      <h1>{card.place.name}</h1>
      <Picture card={card} />
      {news && (
        <Said key={`${news}${m.cycle}.${m.visits}`}>
          {t(`card.${news}`, { n: m.visits, total: m.visits_to_fill })}
        </Said>
      )}
      <div className="stack">
        <h2>{t("card.visits", { n: m.visits, total: m.visits_to_fill })}</h2>
        {m.full && news !== "full" && <p className="strong">{t("card.full")}</p>}
        {card.card.reward_line && <p className="reward">{card.card.reward_line}</p>}
      </div>
      {noteBox}
      {kept && <p>{t(kept, { count: m.visits })}</p>}
      {m.url && (
        <>
          <div className="qr">
            <QRCodeSVG value={m.url} size={200} level="M" fgColor="#1a0708" bgColor="#ffffff" role="img" aria-label={t("card.qr", { place: card.place.name })} title={undefined} />
          </div>
          <div className="stack">
            <p className="strong">{t("card.title")}</p>
            <p>{m.visits === 0 && m.cycle === 1 && !news ? t("card.ready") : t("card.show")}</p>
            <p className="foot">{t("card.notPay")}</p>
            {fresh && <p className="foot">{t("card.again")}</p>}
          </div>
          {p.wallet && card.wallets?.[p.wallet] && <WalletButton placeId={p.placeId} wallet={p.wallet} />}
        </>
      )}
      {lost && <p className="error" role="alert">{t("card.readFailed")}</p>}
      {(stale || lost) && (
        <button type="button" className="go second" disabled={busy} onClick={() => void press(refresh)}>
          {t("button.refresh")}
        </button>
      )}
      {card.state === "left_full" && card.can_rejoin && (
        <button type="button" className="go second" disabled={busy} onClick={() => void press(async () => entered(await getCard(p.placeId)))}>
          {t("button.back")}
        </button>
      )}
      {answer.signedIn && <Credits placeId={p.placeId} pay />}
      {phoneOnly && !p.embedded && note !== "linked" && <ConnectGoogle placeId={p.placeId} />}
      {card.card.powered_by && <p className="foot">{t("card.powered")}</p>}
      <div className="row">
        {card.state !== "left_full" && <Leave placeId={p.placeId} read={readNew} />}
        <SignOut placeId={p.placeId} />
      </div>
    </main>
  );
}

/** The drawn card once it is ready, the place's own photo until then, in one
 *  box. Never both. */
function Picture({ card }: { card: Card }) {
  const t = useT();
  const [broken, setBroken] = useState<string | null>(null);
  const drawn = card.picture !== null && card.picture !== broken ? card.picture : null;
  const src = drawn ?? (card.place.photo !== broken ? card.place.photo : null);
  if (!src) return <div className="picture" aria-hidden />;
  const alt = card.member
    ? t("card.picture", { place: card.place.name, n: card.member.visits, total: card.member.visits_to_fill })
    : card.place.name;
  // Our own storage's file at its own size, or the photo it is made from.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="picture" src={src} alt={alt} width={1125} height={432} onError={() => setBroken(src)} />;
}

/** A result: announced, and it takes the focus. */
function Said({ children, alert, plain }: { children: React.ReactNode; alert?: boolean; plain?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <p ref={ref} tabIndex={-1} className={plain ? "news plain" : "news"} role={alert ? "alert" : "status"}>
      {children}
    </p>
  );
}

function ConnectGoogle({ placeId }: { placeId: string }) {
  const t = useT();
  const google = useGoogle(placeId, true);
  return (
    <div className="ask">
      <p className="sub">{t("connect.why")}</p>
      <button type="button" className="go second" disabled={google.busy} onClick={() => void google.go()}>
        {t("button.connect")}
      </button>
      {google.failed && <p className="error" role="alert">{t("signIn.google")}</p>}
    </div>
  );
}

function SignOut({ placeId }: { placeId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="text"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        if (await signOut(placeId)) window.location.reload();
        else setBusy(false);
      }}
    >
      {t("button.signOut")}
    </button>
  );
}

function Leave({ placeId, read }: { placeId: string; read: () => Promise<boolean> }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="text" onClick={() => setAsking(true)}>
        {t("button.leave")}
      </button>
    );
  }
  return (
    <div className="ask" role="group">
      <p>{t("leave.sure")}</p>
      {failed && <p className="error" role="alert">{t("leave.failed")}</p>}
      <button
        type="button"
        className="go second"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          const r = await leaveCard(placeId);
          // Whatever that said, the card itself is the truth.
          await read();
          setBusy(false);
          if (!r?.ok) setFailed(true);
        }}
      >
        {t("button.leave")}
      </button>
      <button type="button" className="text" disabled={busy} onClick={() => setAsking(false)}>
        {t("button.stay")}
      </button>
    </div>
  );
}
