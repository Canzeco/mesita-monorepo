"use client";

import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import {
  ArrowUp,
  CalendarCheck,
  ChevronRight,
  Clock,
  Heart,
  Loader2,
  Plus,
  Sparkles,
  Users,
  Utensils,
  X,
} from "lucide-react";

import { SizedImage } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import { EFError } from "@/lib/api/_invoke";
import { askMemo, type MemoPlace, type MemoTurn } from "@/lib/api/memo";
import type { Place } from "@/lib/api/places";
import { cardPhoto } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { PlaceOpenLine } from "../home/place-facts";

// MEMO ON DISCOVER (MESITA-7170, Pato 2026-12-16: "Memo here as a chatbot,
// right of searchbar"). The button sits at the right of the search field; the
// chat takes the places column's spot beside the map from md, and the whole
// screen on a phone. Same words and look as the phone app's Memo. A visitor
// has no account: a place's card opens the place, and Reserve opens the app's
// modal, as everywhere on the web.
//
// ITS LOOK (MESITA-7184, Pato's pick): a question and four ideas in one card,
// one open place under them; an answer leads with one large photo card, and
// the next words to say wait above the one message box. Wine is Memo's own
// mark and Send; the visitor's words are grey, never black.

type Line = MemoTurn & { places: MemoPlace[] };

const TRY = [
  ["near", Utensils],
  ["date", Heart],
  ["group", Users],
  ["open", Clock],
] as const;
/** The quick replies after an answer with places. */
const NEXT = ["other", "quiet", "closer"] as const;

const RING = "focus-visible:ring-primary outline-none focus-visible:ring-2";
const CARD = "bg-card border-hairline shrink-0 overflow-hidden rounded-[16px] border";

/** The black pill at the right of the search field. */
export function MemoButton({
  open,
  onClick,
  ref,
}: {
  open: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={t("guest.memo.openSpoken")}
      aria-expanded={open}
      className="bg-foreground text-paper shadow-float focus-visible:ring-primary flex h-12 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98] md:rounded-[12px] md:px-5"
      data-memo-button
    >
      <Sparkles className="size-4 shrink-0" strokeWidth={2} aria-hidden />
      Memo
    </button>
  );
}

/** A place's own words as the cards' facts read them. */
const asPlace = (p: MemoPlace) =>
  ({ id: p.id, slug: p.slug ?? p.id, name: p.name, hours: p.hours, timezone: p.timezone }) as Place;

function Photo({ src, className }: { src: string | null; className: string }) {
  return (
    <span className={cn("bg-muted relative block w-full overflow-hidden", className)}>
      {src ? <SizedImage src={src} size="card" alt="" fill sizes="480px" className="object-cover" /> : null}
    </span>
  );
}

/** The answer's first place: the photo, its facts, and the two things to do. */
function BigPlace({ place, onOpen }: { place: MemoPlace; onOpen: (href: string) => void }) {
  const t = useT();
  const href = placeHref(place.slug || place.id);
  const line = [place.kind, place.address].filter(Boolean).join(" · ");
  const reserves = place.takes_reservations !== false;
  const button = cn(
    "flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] px-3 text-[15px] font-semibold transition active:scale-[0.98]",
    RING,
  );
  return (
    <article className={CARD} data-memo-place>
      {place.photo ? (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => onOpen(href)} className="block w-full">
          <Photo src={place.photo} className="h-[252px]" />
        </button>
      ) : null}
      <div className="flex flex-col gap-3.5 px-4 pt-3.5 pb-4">
        <div className="flex flex-col">
          <h3 className="text-lg leading-[26px] font-bold break-words">{place.name}</h3>
          {line ? <span className="text-muted-foreground text-sm">{line}</span> : null}
          <PlaceOpenLine place={asPlace(place)} className="text-sm" />
        </div>
        <div className={cn("grid gap-2.5", reserves ? "grid-cols-2" : "grid-cols-1")}>
          <button type="button" onClick={() => onOpen(href)} className={cn(button, "bg-fill text-foreground hover:opacity-80")}>
            {t("guest.memo.seePlace")}
          </button>
          {reserves ? (
            <button
              type="button"
              onClick={() => openAppDialog("reserve", place.name)}
              aria-label={t("home.card.reserveInApp", { place: place.name })}
              className={cn(button, "bg-[var(--action-reserve)] text-[var(--action-reserve-foreground)] hover:opacity-90")}
            >
              <CalendarCheck className="size-[18px]" strokeWidth={2.25} aria-hidden />
              Reserve
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/** The other places of an answer: one card of rows, each opens its place. */
function OtherPlaces({ places, onOpen }: { places: MemoPlace[]; onOpen: (href: string) => void }) {
  return (
    <div className={cn(CARD, "divide-hairline divide-y")}>
      {places.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen(placeHref(p.slug || p.id))}
          className={cn("hover:bg-muted flex w-full items-center gap-3 py-2.5 pr-3.5 pl-2.5 text-left", RING, "focus-visible:ring-inset")}
          data-memo-place
        >
          <span className="size-14 shrink-0 overflow-hidden rounded-[10px]">
            <Photo src={p.photo} className="h-full" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block truncate text-[15px] font-semibold">{p.name}</span>
            {p.kind || p.address ? <span className="text-muted-foreground block truncate">{p.kind || p.address}</span> : null}
            <PlaceOpenLine place={asPlace(p)} />
          </span>
          <ChevronRight className="text-muted-foreground size-[18px] shrink-0" strokeWidth={2} aria-hidden />
        </button>
      ))}
    </div>
  );
}

/** Before the first question: what to say, four ideas, and a place that is
 *  open on the map right now (none open, no card). */
function Start({
  near,
  disabled,
  onPick,
  onOpen,
}: {
  near: Place | null;
  disabled: boolean;
  onPick: (words: string) => void;
  onOpen: (href: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h3 className="text-3xl leading-9 font-bold tracking-[-0.015em]">{t("guest.memo.title")}</h3>
        <p className="text-muted-foreground">{t("guest.memo.line")}</p>
      </div>
      <div className={cn(CARD, "divide-hairline divide-y")}>
        {TRY.map(([key, Icon]) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onPick(t(`guest.memo.try.${key}`))}
            className={cn("hover:bg-muted flex min-h-[54px] w-full items-center gap-3.5 pr-3.5 pl-4 text-left text-[15px] font-semibold", RING, "focus-visible:ring-inset")}
          >
            <Icon className="size-5 shrink-0" strokeWidth={2} aria-hidden />
            <span className="flex-1">{t(`guest.memo.try.${key}`)}</span>
            <ChevronRight className="text-muted-foreground size-[18px] shrink-0" strokeWidth={2} aria-hidden />
          </button>
        ))}
      </div>
      {near ? (
        <section className="flex min-h-60 flex-1 flex-col gap-3 md:max-h-[420px]">
          <h3 className="leading-[22px] font-bold">{t("guest.memo.around")}</h3>
          <button
            type="button"
            onClick={() => onOpen(placeHref(near.slug || near.id))}
            className={cn(CARD, RING, "flex min-h-0 flex-1 flex-col text-left")}
            data-memo-near
          >
            <Photo src={cardPhoto(near) ?? null} className="min-h-0 flex-1" />
            <span className="block w-full px-4 pt-3 pb-3.5 text-sm">
              <span className="block truncate text-base leading-[22px] font-bold">{near.name}</span>
              {near.category_label ? <span className="text-muted-foreground block truncate">{near.category_label}</span> : null}
              <PlaceOpenLine place={near} />
            </span>
          </button>
        </section>
      ) : null}
    </div>
  );
}

/** The chat. It stays mounted while closed, so a visitor who looks at the
 *  places again finds the conversation where it was. */
export function MemoPanel({
  open,
  at,
  near,
  onClose,
  onOpenPlace,
}: {
  open: boolean;
  at: { lat: number; lng: number } | null;
  /** An open place on the map, for the start. */
  near: Place | null;
  onClose: () => void;
  onOpenPlace: (href: string) => void;
}) {
  const t = useT();
  const supabase = useMemo(() => browserSupabase(), []);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [wrong, setWrong] = useState<"limit" | "failed" | null>(null);
  const foot = useRef<HTMLDivElement | null>(null);
  const asked = useRef<HTMLParagraphElement | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  // Start over drops the answer still on its way.
  const thread = useRef(0);

  useEffect(() => {
    // Not on a touch screen: its keyboard would cover the ideas.
    if (open && window.matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true });
  }, [open]);
  // An answer reads from its question down, so a tall card never pushes
  // Memo's words off the top.
  useEffect(() => {
    if (wrong) foot.current?.scrollIntoView({ block: "nearest" });
    else asked.current?.scrollIntoView({ block: "start" });
  }, [lines, waiting, wrong]);

  const send = async (words: string) => {
    const query = words.trim();
    if (query.length < 2 || waiting) return;
    const mine = thread.current;
    const before = lines;
    const next: Line[] = [...before, { role: "user", content: query, places: [] }];
    setLines(next);
    setDraft("");
    setWrong(null);
    setWaiting(true);
    try {
      const got = await askMemo(supabase, {
        query,
        history: before.map(({ role, content }) => ({ role, content })),
        at,
        seen: [...new Set(before.flatMap((l) => l.places.map((p) => p.id)))],
      });
      if (mine !== thread.current) return;
      setLines([...next, { role: "assistant", content: got.answer, places: got.places }]);
    } catch (err) {
      if (mine !== thread.current) return;
      // The words go back to the field, so the visitor sends them again.
      setLines(before);
      setDraft(query);
      setWrong(err instanceof EFError && err.code === "limit" ? "limit" : "failed");
    } finally {
      if (mine === thread.current) setWaiting(false);
    }
  };

  const startOver = () => {
    thread.current += 1;
    setLines([]);
    setDraft("");
    setWrong(null);
    setWaiting(false);
    field.current?.focus({ preventScroll: true });
  };

  const ready = draft.trim().length >= 2 && !waiting;
  const talking = lines.length > 0;
  const lastAsked = lines.findLastIndex((l) => l.role === "user");
  const choices = !waiting && !wrong && (lines.at(-1)?.places.length ?? 0) > 0;
  const round = cn("hover:bg-muted flex size-11 items-center justify-center rounded-full", RING);
  const placeholder = t(talking ? "guest.memo.more" : "guest.memo.placeholder");

  return (
    <section
      aria-label="Memo"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className={cn(
        "guest-web bg-card fixed inset-0 z-40 min-h-0 flex-col md:static md:z-auto md:flex-1",
        open ? "flex" : "hidden",
      )}
      data-memo-panel
    >
      <header className="flex h-[60px] shrink-0 items-center pr-2 pl-4">
        <span className="mr-2.5 flex size-[30px] items-center justify-center rounded-full bg-[var(--brand-pink-800)] text-white" aria-hidden>
          <Sparkles className="size-[17px]" strokeWidth={2} />
        </span>
        <h2 className="flex-1 text-lg leading-6 font-bold">Memo</h2>
        {talking ? (
          <button type="button" onClick={startOver} aria-label={t("guest.memo.again")} title={t("guest.memo.again")} className={round}>
            <Plus className="size-[21px]" strokeWidth={2} aria-hidden />
          </button>
        ) : null}
        <button type="button" onClick={onClose} aria-label={t("guest.memo.close")} className={round}>
          <X className="size-[21px]" strokeWidth={2} aria-hidden />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-3 pb-1 text-base" aria-live="polite">
        {talking ? null : <Start near={near} disabled={waiting} onPick={(words) => void send(words)} onOpen={onOpenPlace} />}
        {lines.map((l, i) =>
          l.role === "user" ? (
            <p
              key={i}
              ref={i === lastAsked ? asked : undefined}
              className="bg-fill max-w-[80%] scroll-mt-3 self-end rounded-[18px] rounded-br-[4px] px-4 py-2.5 break-words whitespace-pre-wrap"
            >
              {l.content}
            </p>
          ) : (
            <div key={i} className="flex flex-col gap-5">
              <p className="break-words whitespace-pre-wrap">{l.content}</p>
              {l.places[0] ? <BigPlace place={l.places[0]} onOpen={onOpenPlace} /> : null}
              {l.places.length > 1 ? <OtherPlaces places={l.places.slice(1)} onOpen={onOpenPlace} /> : null}
            </div>
          ),
        )}
        {waiting ? (
          <Loader2 className="text-muted-foreground size-5 shrink-0 animate-spin" role="status" aria-label={t("guest.memo.thinking")} />
        ) : null}
        {wrong ? (
          <p role="alert" className="text-sm">
            {t(`guest.memo.${wrong}`)}{" "}
            {wrong === "limit" ? (
              <button type="button" onClick={() => openAppDialog("app")} className="font-bold underline underline-offset-2">
                {t("guest.memo.getApp")}
              </button>
            ) : null}
          </p>
        ) : null}
        <div ref={foot} />
      </div>

      {choices ? (
        <div className="flex shrink-0 flex-wrap gap-2 px-4 pt-3" data-memo-next>
          {NEXT.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => void send(t(`guest.memo.next.${key}`))}
              className={cn("border-border hover:bg-muted min-h-11 rounded-full border px-4 text-sm font-semibold", RING)}
            >
              {t(`guest.memo.next.${key}`)}
            </button>
          ))}
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
        className="shrink-0 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <div className="bg-card focus-within:border-[#767676] flex items-end gap-2 rounded-[16px] border border-[#c9c9c9] py-1.5 pr-1.5 pl-4 shadow-[0_2px_10px_rgba(23,23,23,0.06)]">
          <textarea
            ref={field}
            rows={1}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter is a new line. Not while an accent or a
              // word is still being composed.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(draft);
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="placeholder:text-muted-foreground field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-6 outline-none"
          />
          <button
            type="submit"
            disabled={!ready}
            aria-label={t("guest.memo.send")}
            className={cn("flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--brand-pink-800)] text-white transition disabled:opacity-40", RING)}
          >
            <ArrowUp className="size-[21px]" strokeWidth={2.25} aria-hidden />
          </button>
        </div>
      </form>
    </section>
  );
}
