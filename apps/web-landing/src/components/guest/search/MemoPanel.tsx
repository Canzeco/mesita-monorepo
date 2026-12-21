"use client";

import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { ArrowUp, Loader2, Plus, Sparkles, X } from "lucide-react";

import { useT } from "@/i18n/useT";
import { EFError } from "@/lib/api/_invoke";
import { askMemo, type MemoPlace, type MemoTurn } from "@/lib/api/memo";
import type { Place } from "@/lib/api/places";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { routeHref } from "../routes";
import { BigPlace, MemoStart, OtherPlaces, RING } from "./MemoCards";

// MEMO ON DISCOVER (MESITA-7170, Pato 2026-12-16: "Memo here as a chatbot,
// right of searchbar"). The button sits at the right of the search field; the
// chat takes the places column's spot beside the map from md, and the whole
// screen on a phone. Same words and look as the phone app's Memo. A visitor
// has no account: a place's card opens the place, and Reserve opens the app's
// modal, as everywhere on the web.
//
// ITS LOOK (MESITA-7184, Pato's pick): simple questions in one card, only
// ones Mesita has the data to answer, and one open place under them; an answer
// leads with one large photo card. Wine is Memo's own mark and Send; the
// visitor's words are grey, never black.

type Line = MemoTurn & { places: MemoPlace[] };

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
      className="bg-foreground text-paper shadow-ds-float focus-visible:ring-primary md:rounded-ds-md flex h-12 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98] md:px-5"
      data-memo-button
    >
      <Sparkles className="size-4 shrink-0" strokeWidth={2} aria-hidden />
      Memo
    </button>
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
    if (open && window.matchMedia("(pointer: fine)").matches)
      field.current?.focus({ preventScroll: true });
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
    const next: Line[] = [
      ...before,
      { role: "user", content: query, places: [] },
    ];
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
      setLines([
        ...next,
        { role: "assistant", content: got.answer, places: got.places },
      ]);
    } catch (err) {
      if (mine !== thread.current) return;
      // The words go back to the field, so the visitor sends them again.
      setLines(before);
      setDraft(query);
      setWrong(
        err instanceof EFError && err.code === "limit" ? "limit" : "failed",
      );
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
  const round = cn(
    "hover:bg-muted flex size-11 items-center justify-center rounded-full",
    RING,
  );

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
        <span
          className="bg-ds-tint text-ds-ink mr-3 flex size-[30px] items-center justify-center rounded-full"
          aria-hidden
        >
          <Sparkles className="size-[17px]" strokeWidth={2} />
        </span>
        <h2 className="flex-1 text-[17px] leading-6 font-bold">Memo</h2>
        {talking ? (
          <button
            type="button"
            onClick={startOver}
            aria-label={t("guest.memo.again")}
            title={t("guest.memo.again")}
            className={round}
          >
            <Plus className="size-[21px]" strokeWidth={2} aria-hidden />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guest.memo.close")}
          className={round}
        >
          <X className="size-[21px]" strokeWidth={2} aria-hidden />
        </button>
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-3 pb-1 text-base"
        aria-live="polite"
      >
        {talking ? null : (
          <MemoStart
            near={near}
            disabled={waiting}
            onPick={(words) => void send(words)}
            onOpen={onOpenPlace}
          />
        )}
        {lines.map((l, i) =>
          l.role === "user" ? (
            <p
              key={i}
              ref={i === lastAsked ? asked : undefined}
              className="bg-fill rounded-ds-lg rounded-br-ds-xs max-w-[80%] scroll-mt-3 self-end px-4 py-3 break-words whitespace-pre-wrap"
            >
              {l.content}
            </p>
          ) : (
            <div key={i} className="flex flex-col gap-5">
              <p className="break-words whitespace-pre-wrap">{l.content}</p>
              {l.places[0] ? (
                <BigPlace place={l.places[0]} onOpen={onOpenPlace} />
              ) : null}
              {l.places.length > 1 ? (
                <OtherPlaces places={l.places.slice(1)} onOpen={onOpenPlace} />
              ) : null}
            </div>
          ),
        )}
        {waiting ? (
          <Loader2
            className="text-muted-foreground size-5 shrink-0 animate-spin"
            role="status"
            aria-label={t("guest.memo.thinking")}
          />
        ) : null}
        {wrong ? (
          <p role="alert" className="text-[15px]/5">
            {t(`guest.memo.${wrong}`)}{" "}
            {wrong === "limit" ? (
              <Link
                href={routeHref("consumerApp")}
                className="font-bold underline underline-offset-2"
              >
                {t("guest.memo.getApp")}
              </Link>
            ) : null}
          </p>
        ) : null}
        <div ref={foot} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
        className="shrink-0 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <div className="bg-card focus-within:border-ds-border rounded-ds-lg border-ds-border shadow-ds-card flex items-end gap-2 border py-2 pr-2 pl-4">
          <textarea
            ref={field}
            rows={1}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter is a new line. Not while an accent or a
              // word is still being composed.
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send(draft);
              }
            }}
            placeholder={t("guest.memo.placeholder")}
            aria-label={t("guest.memo.placeholder")}
            className="placeholder:text-muted-foreground field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-3 text-base leading-6 outline-none"
          />
          <button
            type="submit"
            disabled={!ready}
            aria-label={t("guest.memo.send")}
            className={cn(
              "rounded-ds-md bg-ds-tint text-ds-ink flex size-11 shrink-0 items-center justify-center transition disabled:opacity-40",
              RING,
            )}
          >
            <ArrowUp className="size-[21px]" strokeWidth={2.25} aria-hidden />
          </button>
        </div>
      </form>
    </section>
  );
}
