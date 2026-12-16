"use client";

import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { ArrowUp, CalendarCheck, Loader2, Sparkles, X } from "lucide-react";

import { useT } from "@/i18n/useT";
import { EFError } from "@/lib/api/_invoke";
import { askMemo, type MemoPlace, type MemoTurn } from "@/lib/api/memo";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";

// MEMO ON DISCOVER (MESITA-7170, Pato 2026-12-16: "Memo here as a chatbot,
// right of searchbar"). The button sits at the right of the search field; the
// chat takes the places column's spot beside the map from md, and the whole
// screen on a phone. Same words and look as the phone app's Memo. A visitor
// has no account: a place's card opens the place, and Reserve opens the app's
// modal, as everywhere on the web.

type Line = MemoTurn & { places: MemoPlace[] };

const TRY = ["near", "date", "open"] as const;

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

function PlaceRow({ place, onOpen }: { place: MemoPlace; onOpen: (href: string) => void }) {
  const t = useT();
  return (
    <div className="bg-card flex items-center gap-3 rounded-[16px] border border-[#ebebeb] p-2.5" data-memo-place>
      <button
        type="button"
        onClick={() => onOpen(placeHref(place.slug || place.id))}
        className="focus-visible:ring-primary flex min-w-0 flex-1 items-center gap-3 rounded-[10px] text-left outline-none focus-visible:ring-2"
      >
        {place.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- the stored photo, as the cards draw it
          <img src={place.photo} alt="" className="size-12 shrink-0 rounded-[10px] object-cover" />
        ) : (
          <span className="bg-muted size-12 shrink-0 rounded-[10px]" aria-hidden />
        )}
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-[15px] font-bold">{place.name}</span>
          {place.address ? (
            <span className="text-muted-foreground block truncate text-[13px]">{place.address}</span>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        onClick={() => openAppDialog("reserve", place.name)}
        aria-label={t("home.card.reserveInApp", { place: place.name })}
        className="bg-foreground text-paper focus-visible:ring-primary flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2"
      >
        <CalendarCheck className="size-3.5" strokeWidth={2.25} aria-hidden />
        Reserve
      </button>
    </div>
  );
}

/** The chat. It stays mounted while closed, so a visitor who looks at the
 *  places again finds the conversation where it was. */
export function MemoPanel({
  open,
  at,
  onClose,
  onOpenPlace,
}: {
  open: boolean;
  at: { lat: number; lng: number } | null;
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
  const field = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open) field.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    foot.current?.scrollIntoView({ block: "nearest" });
  }, [lines, waiting, wrong]);

  const send = async (words: string) => {
    const query = words.trim();
    if (query.length < 2 || waiting) return;
    const before = lines;
    const asked: Line[] = [...before, { role: "user", content: query, places: [] }];
    setLines(asked);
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
      setLines([...asked, { role: "assistant", content: got.answer, places: got.places }]);
    } catch (err) {
      // The words go back to the field, so the visitor sends them again.
      setLines(before);
      setDraft(query);
      setWrong(err instanceof EFError && err.code === "limit" ? "limit" : "failed");
    } finally {
      setWaiting(false);
    }
  };

  const ready = draft.trim().length >= 2 && !waiting;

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
      <header className="border-hairline flex h-14 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <Sparkles className="size-[18px] shrink-0" strokeWidth={2} aria-hidden />
        <h2 className="flex-1 text-[17px] font-bold">Memo</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guest.memo.close")}
          className="hover:bg-muted focus-visible:ring-primary flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2"
        >
          <X className="size-5" strokeWidth={2} aria-hidden />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4 text-[15px] leading-[22px]" aria-live="polite">
        <p>{t("guest.memo.hello")}</p>
        {lines.length === 0 && !waiting
          ? TRY.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => void send(t(`guest.memo.try.${key}`))}
                className="bg-muted focus-visible:ring-primary rounded-[14px] px-4 py-3 text-left text-sm outline-none hover:opacity-80 focus-visible:ring-2"
              >
                {t(`guest.memo.try.${key}`)}
              </button>
            ))
          : null}
        {lines.map((l, i) =>
          l.role === "user" ? (
            <p key={i} className="bg-foreground text-paper max-w-[85%] self-end rounded-[18px] px-3.5 py-2 break-words whitespace-pre-wrap">
              {l.content}
            </p>
          ) : (
            <div key={i} className="flex flex-col gap-3">
              <p className="break-words whitespace-pre-wrap">{l.content}</p>
              {l.places.map((p) => (
                <PlaceRow key={p.id} place={p} onOpen={onOpenPlace} />
              ))}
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

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
        className="border-hairline flex shrink-0 items-end gap-2 border-t px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]"
      >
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
          placeholder={t("guest.memo.placeholder")}
          aria-label={t("guest.memo.placeholder")}
          className="bg-muted placeholder:text-muted-foreground focus-visible:ring-foreground/20 field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-[22px] px-4 py-2.5 text-base leading-6 outline-none focus-visible:ring-2"
        />
        <button
          type="submit"
          disabled={!ready}
          aria-label={t("guest.memo.send")}
          className="bg-foreground text-paper focus-visible:ring-primary flex size-11 shrink-0 items-center justify-center rounded-full transition outline-none focus-visible:ring-2 disabled:opacity-40"
        >
          <ArrowUp className="size-5" strokeWidth={2.25} aria-hidden />
        </button>
      </form>
    </section>
  );
}
