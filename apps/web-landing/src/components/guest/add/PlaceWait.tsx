"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, Check, ChevronUp, MapPin, X } from "lucide-react";

import { addPayment, freeTestAdd, previewToAdd } from "@/lib/api/add-place";
import { browserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { Z_BOTTOM_NAV } from "../chrome";
import { LocalDialog } from "../home/LocalDialog";
import { barShowsOn } from "../routes";
import { useKeyboardOpen } from "../use-keyboard-open";
import {
  closeWait,
  dropWait,
  END_MS,
  freeAnswer,
  keepPhoto,
  openWait,
  paidAnswer,
  patchWait,
  restoreWaits,
  SLOW_MS,
  startWait,
  takeCheckout,
  useWaits,
  waitOf,
  type Wait,
} from "./build-wait";
import { PageBuilds } from "./PageBuilds";

// WAITING FOR A PLACE (MESITA-6612, MESITA-8142): mounted once in the shell.
// Stripe returns with `?place_create=<row>` and the free test starts one from
// its box (create/CreateDialog); the place is made with no owner and claimed
// later. The window shows its page filling in and can be closed: the wait goes
// on in a bar at the foot of every page, and says there when it is ready.
// A visitor never reads that a place is "building" (Pato, MESITA-7433).

const POLL_MS = 3000;
/** Once it is late, it is asked for less. */
const SLOW_POLL_MS = 10_000;
/** Looks that find nothing after a free add's call broke: it was never made. */
const EMPTY_LOOKS = 10;

/** How full the line is: by time alone, since the server says only "not yet".
 *  It slows down and never fills before the place is ready. */
const PACE_MS = 80_000;
const fullness = (elapsed: number) =>
  0.04 + 0.92 * (1 - Math.exp(-Math.max(0, elapsed) / PACE_MS));

function useFullness(wait: Wait): number {
  const [time, setTime] = useState(() => Date.now());
  const over = wait.state === "ready";
  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [over]);
  return over ? 1 : fullness(time - wait.startedAt);
}

export function PlaceWait() {
  const { waits, openKey, photos } = useWaits();

  // Back from Stripe: the row rides in the address.
  useEffect(() => {
    restoreWaits();
    const params = new URLSearchParams(window.location.search);
    const rowId = params.get("place_create");
    if (!rowId) return;
    const cancelled = params.get("cancel") === "1";
    params.delete("place_create");
    params.delete("cancel");
    const rest = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${rest ? `?${rest}` : ""}`,
    );
    const place = takeCheckout();
    if (cancelled) {
      void addPayment(browserSupabase(), rowId, true).catch(() => null);
      return;
    }
    startWait(
      {
        source: "paid",
        id: rowId,
        name: place?.name ?? "",
        googlePlaceId: place?.googlePlaceId ?? null,
      },
      true,
    );
  }, []);

  const open = waits.find((w) => w.key === openKey);
  // One bar: a place with news first (ready or refused), else the newest.
  const barred =
    waits.find((w) => w.state === "ready" || w.state === "failed") ?? waits[0];
  const photoOf = (w: Wait) =>
    w.googlePlaceId ? (photos[w.googlePlaceId] ?? null) : null;

  return (
    <>
      {waits
        .filter((w) => w.state !== "ready" && w.state !== "failed")
        .map((w) => (
          <Ask key={w.key} waitKey={w.key} />
        ))}
      {waits.map((w) =>
        w.googlePlaceId && photos[w.googlePlaceId] === undefined ? (
          <ReadPhoto key={w.key} googlePlaceId={w.googlePlaceId} />
        ) : null,
      )}
      {open ? <WaitWindow wait={open} photo={photoOf(open)} /> : null}
      {barred ? (
        <WaitBar
          key={barred.key}
          wait={barred}
          photo={photoOf(barred)}
          hidden={open !== undefined}
        />
      ) : null}
    </>
  );
}

/** Asks for one wait until the place is ready, refused, or too long away. */
function Ask({ waitKey }: { waitKey: string }) {
  useEffect(() => {
    let stop = false;
    let busy = false;
    let empty = 0;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      const wait = waitOf(waitKey);
      if (!wait || busy) return;
      const elapsed = Date.now() - wait.startedAt;
      if (elapsed >= END_MS) {
        dropWait(waitKey);
        return;
      }
      busy = true;
      const late = elapsed >= SLOW_MS;
      let found: Partial<Pick<Wait, "state" | "href" | "name">> | null = null;
      try {
        if (wait.source === "paid") {
          found = paidAnswer(await addPayment(browserSupabase(), wait.id));
        } else {
          const answer = await freeTestAdd(browserSupabase(), wait.id, true);
          found = freeAnswer(answer);
          if (
            wait.state === "checking" &&
            answer.kind === "none" &&
            (++empty >= EMPTY_LOOKS || late)
          )
            found = { state: "failed" };
        }
      } catch (err) {
        // No such payment: nothing will come. Any other failed read waits for
        // the next one.
        if (!stop && (err as { status?: unknown })?.status === 404) {
          dropWait(waitKey);
          return;
        }
      }
      busy = false;
      if (stop) return;
      // Not known to exist: never "almost ready".
      if (found || wait.state !== "checking")
        patchWait(waitKey, {
          ...found,
          ...(late && (!found || found.state === "adding")
            ? { state: "slow" }
            : {}),
        });
      timer = setTimeout(() => void ask(), late ? SLOW_POLL_MS : POLL_MS);
    };
    // A hidden tab's timers sleep: back on it, ask at once.
    const back = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void ask();
    };
    void ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [waitKey]);
  return null;
}

/** The listing's photo, read again after Stripe or a reload. */
function ReadPhoto({ googlePlaceId }: { googlePlaceId: string }) {
  useEffect(() => {
    let stop = false;
    void previewToAdd(browserSupabase(), googlePlaceId).then((p) => {
      if (!stop) keepPhoto(googlePlaceId, p?.photoUrl ?? null);
    });
    return () => {
      stop = true;
    };
  }, [googlePlaceId]);
  return null;
}

/** A photo that does not load is a place with no photo. */
const noPhoto = (wait: Wait) => {
  if (wait.googlePlaceId) keepPhoto(wait.googlePlaceId, null);
};

const ROUND_X =
  "flex size-11 shrink-0 items-center justify-center rounded-full transition outline-none focus-visible:ring-2 focus-visible:ring-ds-ink";
const PILL =
  "text-ds-ink flex h-[50px] w-full items-center justify-center rounded-full px-5 text-[17px] leading-[22px] font-semibold transition outline-none hover:opacity-90 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2";

function useOpenPlace(wait: Wait): () => void {
  const router = useRouter();
  return () => {
    dropWait(wait.key);
    if (wait.href) router.push(wait.href);
  };
}

function WaitWindow({ wait, photo }: { wait: Wait; photo: string | null }) {
  const t = useT();
  const openPlace = useOpenPlace(wait);
  const name = wait.name || t("guest.addPlace.wait.aPlace");
  const failed = wait.state === "failed";
  const ready = wait.state === "ready";
  const title = failed
    ? t("guest.addPlace.backFailedTitle")
    : t(`guest.addPlace.wait.${ready ? "readyTitle" : "title"}`, { name });
  const line = failed
    ? t(
        wait.source === "paid"
          ? "guest.addPlace.backFailedLine"
          : "guest.addPlace.failed",
      )
    : wait.state === "slow"
      ? t("guest.addPlace.buildingSlow")
      : t(`guest.addPlace.wait.${ready ? "readyLine" : "line"}`);

  return (
    <LocalDialog open onClose={closeWait} ariaLabel={title} fit sheet>
      <div
        className="text-ds-ink flex min-h-0 flex-col overflow-y-auto"
        data-place-wait={wait.state}
      >
        {failed ? (
          <span className="rounded-ds-md bg-ds-status-red text-ds-status-red-ink mt-10 flex size-12 shrink-0 items-center justify-center self-center">
            <AlertCircle aria-hidden className="size-6" strokeWidth={2} />
          </span>
        ) : (
          <PageBuilds
            name={name}
            photo={photo}
            onPhotoError={() => noPhoto(wait)}
            ready={ready}
          />
        )}
        <button
          type="button"
          onClick={closeWait}
          aria-label={t("guest.addPlace.close")}
          className={cn(
            ROUND_X,
            "text-ds-ink hover:bg-ds-fill absolute top-3 right-3",
            failed ? "bg-ds-fill" : "bg-ds-paper",
          )}
        >
          <X aria-hidden className="size-5" strokeWidth={2.2} />
        </button>
        <div className="flex flex-col gap-5 p-6 max-md:pb-[max(2rem,env(safe-area-inset-bottom))] [@media(max-height:480px)]:pt-14">
          <div
            role="status"
            className="flex flex-col gap-2 text-center text-balance"
          >
            <h2 className="text-[22px] leading-7 font-bold tracking-[-0.2px]">
              {title}
            </h2>
            <p className="text-ds-muted text-[15px] leading-5">{line}</p>
          </div>
          {ready || failed ? null : <Progress wait={wait} />}
          <div className="flex flex-col gap-3">
            {/* One button in every state, so a keyboard keeps its place. */}
            <button
              type="button"
              onClick={ready ? openPlace : closeWait}
              className={cn(
                PILL,
                ready ? "bg-ds-tint text-ds-on-tint" : "bg-ds-fill",
              )}
            >
              {t(
                ready
                  ? "guest.addPlace.wait.see"
                  : failed
                    ? "guest.addPlace.close"
                    : "guest.addPlace.wait.keepExploring",
              )}
            </button>
            {ready || failed ? null : (
              <p className="text-ds-muted text-center text-[13px] leading-[18px]">
                {t("guest.addPlace.wait.goesOn")}
              </p>
            )}
          </div>
        </div>
      </div>
    </LocalDialog>
  );
}

function Progress({ wait }: { wait: Wait }) {
  const t = useT();
  const full = Math.round(useFullness(wait) * 100);
  return (
    <div
      role="progressbar"
      aria-label={t("guest.addPlace.wait.progress")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={full}
      className="bg-ds-fill-strong h-1.5 shrink-0 overflow-hidden rounded-full"
    >
      <div
        className="bg-ds-tint h-full rounded-full transition-[width] duration-1000 ease-linear"
        style={{ width: `${full}%` }}
      />
    </div>
  );
}

/** The window drops into the bar. */
const TUCK =
  "@keyframes wait-tuck { from { opacity: 0; transform: translateY(-28px) scale(1.06); } to { opacity: 1; transform: none; } }";

/** The closed window: over the phone's bottom bar, at the right corner from
 *  lg. Under every window and the place modal. */
function WaitBar({
  wait,
  photo,
  hidden,
}: {
  wait: Wait;
  photo: string | null;
  /** Its window is open. */
  hidden: boolean;
}) {
  const t = useT();
  const openPlace = useOpenPlace(wait);
  const pathname = usePathname() ?? "/";
  const typing = useKeyboardOpen();
  // The window closed into this bar: focus lands here, not in the field that
  // opened the add, which would raise the keyboard and hide the bar.
  const bar = useRef<HTMLDivElement | null>(null);
  const wasHidden = useRef(hidden);
  useEffect(() => {
    if (wasHidden.current && !hidden)
      bar.current?.querySelector("button")?.focus({ preventScroll: true });
    wasHidden.current = hidden;
  }, [hidden]);
  const { state } = wait;
  const name = wait.name || t("guest.addPlace.wait.aPlace");
  const ready = state === "ready";
  const failed = state === "failed";
  // Already on its page.
  if (ready && pathname === wait.href) return null;

  const title =
    ready || failed ? name : t("guest.addPlace.wait.barTitle", { name });
  const line = t(
    failed
      ? "guest.addPlace.backFailedTitle"
      : `guest.addPlace.wait.${ready ? "barReady" : state === "slow" ? "barSlow" : "barTime"}`,
  );
  return (
    <div
      ref={bar}
      className={cn(
        "guest-web fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:left-auto md:w-[372px] lg:right-6 lg:bottom-6",
        !barShowsOn(pathname) && "max-md:hidden",
        typing && "max-lg:hidden",
        hidden && "invisible",
        Z_BOTTOM_NAV,
      )}
      data-place-wait-bar={state}
    >
      <style>{TUCK}</style>
      <span role="status" className="sr-only">
        {hidden ? "" : `${title}. ${line}`}
      </span>
      <div
        className={cn(
          "rounded-ds-xl bg-ds-paper text-ds-ink shadow-ds-float flex w-full items-center gap-1 p-3",
          !hidden && "motion-safe:animate-[wait-tuck_.3s_ease-out]",
        )}
      >
        {/* The same button once it is ready, so focus is not lost. */}
        <button
          type="button"
          onClick={ready ? openPlace : () => openWait(wait.key)}
          className="focus-visible:ring-ds-ink rounded-ds-md flex min-w-0 flex-1 items-center gap-3 outline-none focus-visible:ring-2"
        >
          <Thumb wait={wait} photo={photo} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
            <span className="truncate text-[15px] leading-5 font-semibold">
              {title}
            </span>
            <span className="text-ds-muted truncate text-[13px] leading-[18px]">
              {line}
            </span>
          </span>
          {ready ? null : (
            <ChevronUp
              aria-hidden
              className="text-ds-muted mr-1 size-5 shrink-0"
              strokeWidth={2.5}
            />
          )}
        </button>
        {ready ? (
          <button
            type="button"
            onClick={openPlace}
            className="bg-ds-tint text-ds-on-tint focus-visible:ring-ds-ink flex h-11 shrink-0 items-center rounded-full px-5 text-[15px] leading-5 font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2"
          >
            {t("guest.addPlace.wait.seeShort")}
          </button>
        ) : null}
        {ready || failed || state === "slow" ? (
          <button
            type="button"
            onClick={() => dropWait(wait.key)}
            aria-label={t("guest.addPlace.close")}
            className={cn(ROUND_X, "text-ds-muted hover:bg-ds-fill -mr-1")}
          >
            <X aria-hidden className="size-5" strokeWidth={2.2} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The place's round photo in a ring that fills with the wait. */
function Thumb({ wait, photo }: { wait: Wait; photo: string | null }) {
  const full = useFullness(wait);
  const failed = wait.state === "failed";
  const ready = wait.state === "ready";
  const round = 2 * Math.PI * 24;
  return (
    <span aria-hidden className="relative block size-[52px] shrink-0">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt=""
          onError={() => noPhoto(wait)}
          className="absolute top-1.5 left-1.5 size-10 rounded-full object-cover"
        />
      ) : (
        <span className="bg-ds-pink-950 text-ds-pink-200 absolute top-1.5 left-1.5 flex size-10 items-center justify-center rounded-full">
          <MapPin className="size-5" strokeWidth={2} />
        </span>
      )}
      <svg
        viewBox="0 0 52 52"
        className="absolute inset-0 size-full -rotate-90"
        fill="none"
        strokeWidth="3"
      >
        <circle cx="26" cy="26" r="24" className="stroke-ds-fill-strong" />
        {failed ? null : (
          <circle
            cx="26"
            cy="26"
            r="24"
            strokeLinecap="round"
            className="stroke-ds-pink-500 transition-[stroke-dashoffset] duration-1000 ease-linear"
            strokeDasharray={round}
            strokeDashoffset={round * (1 - full)}
          />
        )}
      </svg>
      {ready || failed ? (
        <span
          className={cn(
            "border-ds-paper absolute -right-[3px] -bottom-[3px] flex size-[22px] items-center justify-center rounded-full border-2",
            failed
              ? "bg-ds-status-red text-ds-status-red-ink"
              : "bg-ds-tint text-ds-on-tint",
          )}
        >
          {failed ? (
            <AlertCircle className="size-3" strokeWidth={3} />
          ) : (
            <Check className="size-[11px]" strokeWidth={3.5} />
          )}
        </span>
      ) : null}
    </span>
  );
}
