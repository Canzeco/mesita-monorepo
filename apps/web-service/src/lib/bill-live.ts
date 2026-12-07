// The waiter's page on its bill's Realtime topic (MESITA-5812). The guest's
// side is apps/mobile-consumer/src/lib/realtime/bill-channel.ts (MESITA-5780);
// the server side is MESITA-5740. The two apps are separate install roots,
// so this file speaks the same wire contract rather than importing it:
//
//   topic     `bill:<channel_key>`, PUBLIC. service-bill-get answers it as
//             `bill.topic` while the bill runs and the flag `bill_realtime`
//             is on, else null. channel_key is 128 random bits
//             (gen_random_bytes(16), migration 20270126092600): not
//             derivable from the bill id or the scan token, and no other
//             read carries it out.
//   "change"  { version }, sent by the DATABASE when the bill changes. A
//             nudge: the page re-reads through service-bill-get, which decides.
//   "typing"  { bill_cents, tip_cents, step }, sent by THIS page while the
//             waiter types, at most 10 a second. A preview on the guest's
//             screen only: the bill is what service-bill-send stores.
//   presence  each side tracks `{ side }` under its own key; this page is
//             "waiter". The guest missing from the topic is this page's amber
//             "Reconnecting…". Presence never ends anything: only the
//             server's read does.
//
// A join that fails or a socket that closes leaves the page on its 5 s read
// (MESITA-5824), with nothing on screen. Framework-free BillLink, with useBillLive
// wiring it to React; bill-live.test.ts drives the class with a fake client.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Typing } from "./bill-api";
import { realtimeClient } from "./visit-api";

export const BILL_EVENT = "change";
export const BILL_TYPING_EVENT = "typing";
/** At most this often a typing event (10 a second). */
export const TYPING_EVERY_MS = 100;
/** A presence gap shorter than this draws nothing (a rejoin, a blip). */
export const AWAY_AFTER_MS = 1000;
const RETRY_FIRST_MS = 1_000;
const RETRY_MAX_MS = 30_000;
const BILL_TOPIC = /^bill:[0-9a-f]{32}$/;

/** A topic the server could have answered, or null. */
export function billTopicOrNull(topic: unknown): string | null {
  return typeof topic === "string" && BILL_TOPIC.test(topic) ? topic : null;
}

/** Whether the guest is on the topic in a presence state. */
export function guestPresent(state: Record<string, unknown> | null | undefined): boolean {
  if (!state || typeof state !== "object") return false;
  return Object.values(state).some(
    (metas) => Array.isArray(metas) && metas.some((m) => !!m && typeof m === "object" && (m as Record<string, unknown>).side === "guest"),
  );
}

export type ChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

/** The slice of a public RealtimeChannel this file uses. */
export type LinkChannel = {
  on(type: "broadcast", filter: { event: string }, callback: (message: { payload?: unknown }) => void): LinkChannel;
  on(type: "presence", filter: { event: "sync" }, callback: () => void): LinkChannel;
  subscribe(callback: (status: ChannelStatus, err?: Error) => void): unknown;
  presenceState(): Record<string, unknown>;
  track(payload: Record<string, unknown>): Promise<unknown>;
  send(message: { type: "broadcast"; event: string; payload: Record<string, unknown> }): Promise<unknown>;
};

/** The slice of a SupabaseClient this file uses. */
export type LinkClient = {
  channel(topic: string, opts: { config: { private: false; presence: { key: string }; broadcast: { self: false } } }): LinkChannel;
  removeChannel(channel: LinkChannel): unknown;
};

export type LinkClock = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type LinkHandlers = {
  /** The bill changed, or the channel came back and events may have been missed: re-read. */
  change(): void;
  /** Whether the guest is on the topic now. */
  guest(here: boolean): void;
  /** Joined or not: the page polls fast only while it is not. */
  joined(joined: boolean): void;
};

const realClock: LinkClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as number),
};

/**
 * One bill topic, joined as the waiter. realtime-js rejoins a refused or
 * timed-out join and reconnects a dropped socket by itself; every SUBSCRIBED
 * after the first asks for one re-read. A channel the server closed is
 * opened again here, with backoff.
 */
export class BillLink {
  private channel: LinkChannel | null = null;
  private stopped = false;
  private everSubscribed = false;
  private subscribed = false;
  private guestHere = false;
  private retryMs = RETRY_FIRST_MS;
  private retryTimer: unknown = null;
  // Typing: the newest digits, the last sent, and when.
  private pending: Typing | null = null;
  private last: Typing | null = null;
  private sentAt = -Infinity;
  private typingTimer: unknown = null;

  constructor(
    private readonly client: LinkClient,
    private readonly topic: string,
    private readonly handlers: LinkHandlers,
    private readonly clock: LinkClock = realClock,
  ) {}

  start(): void {
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.cancel("retryTimer");
    this.cancel("typingTimer");
    const channel = this.channel;
    this.channel = null;
    this.setSubscribed(false);
    if (channel) {
      void Promise.resolve()
        .then(() => this.client.removeChannel(channel))
        .catch((err: unknown) => console.error("[realtime] removeChannel failed:", err));
    }
  }

  /** Back in view or online: a channel the server closed opens again now. */
  visible(): void {
    if (this.stopped || this.channel) return;
    this.retryMs = RETRY_FIRST_MS;
    this.cancel("retryTimer");
    this.open();
  }

  get isSubscribed(): boolean {
    return this.subscribed;
  }

  /** The digits on the keypad. Sent at most every TYPING_EVERY_MS, the
   *  newest wins; false while not joined (then the digits go nowhere: MESITA-5824). */
  typing(t: Typing): boolean {
    if (!this.subscribed) return false;
    this.pending = { bill_cents: t.bill_cents, tip_cents: t.tip_cents, step: t.step };
    this.flush();
    return true;
  }

  private flush() {
    if (this.stopped || !this.subscribed || !this.pending || this.typingTimer !== null) return;
    const wait = this.sentAt + TYPING_EVERY_MS - this.clock.now();
    if (wait > 0) {
      this.typingTimer = this.clock.setTimeout(() => {
        this.typingTimer = null;
        this.flush();
      }, wait);
      return;
    }
    const t = this.pending;
    this.pending = null;
    if (this.last && same(this.last, t)) return;
    this.last = t;
    this.sentAt = this.clock.now();
    const channel = this.channel;
    if (!channel) return;
    void channel
      .send({ type: "broadcast", event: BILL_TYPING_EVENT, payload: { ...t } })
      .catch((e: unknown) => console.warn("[realtime] typing not sent:", e));
  }

  /** The guest (re)joined: they hear the digits on the keypad now. */
  private resendTyping() {
    if (!this.last && !this.pending) return;
    this.pending ??= this.last;
    this.last = null;
    this.flush();
  }

  private open() {
    if (this.stopped || this.channel) return;
    const channel = this.client.channel(this.topic, {
      config: { private: false, presence: { key: "waiter" }, broadcast: { self: false } },
    });
    channel
      .on("broadcast", { event: BILL_EVENT }, () => {
        if (this.channel === channel) this.call(() => this.handlers.change());
      })
      .on("presence", { event: "sync" }, () => {
        if (this.channel !== channel) return;
        const here = guestPresent(channel.presenceState());
        if (here && !this.guestHere) this.resendTyping();
        this.guestHere = here;
        this.call(() => this.handlers.guest(here));
      });
    this.channel = channel;
    channel.subscribe((status, err) => {
      if (this.stopped || this.channel !== channel) return;
      if (status === "SUBSCRIBED") {
        this.retryMs = RETRY_FIRST_MS;
        this.setSubscribed(true);
        // The waiter is here: the guest's "Reconnecting…" clears.
        void channel.track({ side: "waiter" }).catch((e: unknown) => console.warn("[realtime] track failed:", e));
        if (this.everSubscribed) this.call(() => this.handlers.change());
        this.everSubscribed = true;
        this.flush();
        return;
      }
      this.setSubscribed(false);
      if (status === "CLOSED") {
        this.channel = null;
        this.scheduleRetry();
        return;
      }
      console.warn(`[realtime] bill ${status}`, err ?? "");
    });
  }

  private call(fn: () => void) {
    try {
      fn();
    } catch (err) {
      console.error("[realtime] a bill handler threw:", err);
    }
  }

  private setSubscribed(joined: boolean) {
    if (this.subscribed === joined) return;
    this.subscribed = joined;
    if (!joined) {
      this.cancel("typingTimer");
      this.guestHere = false;
    }
    this.call(() => this.handlers.joined(joined));
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer !== null) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    this.retryTimer = this.clock.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, wait);
  }

  private cancel(which: "retryTimer" | "typingTimer") {
    if (this[which] === null) return;
    this.clock.clearTimeout(this[which]);
    this[which] = null;
  }
}

function same(a: Typing, b: Typing): boolean {
  return a.bill_cents === b.bill_cents && a.tip_cents === b.tip_cents && a.step === b.step;
}

export type BillLive = {
  /** Joined now: the page reads every LISTEN_READ_MS and sends typing here. */
  joined: boolean;
  /** The guest was on the topic and has been gone AWAY_AFTER_MS: the amber. */
  guestAway: boolean;
  /** The keypad's digits; false when not joined (nothing else carries them, MESITA-5824). */
  typing(t: Typing): boolean;
};

/** One read every 5 s while joined: the safety net, and the waiter's
 *  heartbeat (service-bill-get stamps waiter_seen_at). */
export const LISTEN_READ_MS = 5000;

/** The page on `topic` (service-bill-get's bill.topic). Null or not a topic:
 *  nothing opens and the page runs on its 5 s read (MESITA-5824). `onChange` hears every
 *  { version } and every rejoin, and the guest's going away: re-read. */
export function useBillLive(topic: string | null | undefined, onChange: () => void): BillLive {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  const link = useRef<BillLink | null>(null);
  const valid = billTopicOrNull(topic);
  const [state, setState] = useState({ topic: null as string | null, joined: false, guestAway: false });

  useEffect(() => {
    if (!valid) return;
    let client: LinkClient;
    try {
      client = realtimeClient() as unknown as LinkClient;
    } catch (err) {
      console.error("[realtime] no Supabase client:", err);
      return;
    }
    let seen = false;
    let awayTimer: ReturnType<typeof setTimeout> | null = null;
    const clearAway = () => {
      if (awayTimer !== null) clearTimeout(awayTimer);
      awayTimer = null;
    };
    const patch = (p: Partial<{ joined: boolean; guestAway: boolean }>) =>
      setState((s) => ({ ...(s.topic === valid ? s : { joined: false, guestAway: false }), ...p, topic: valid }));
    const live = new BillLink(client, valid, {
      change: () => latest.current(),
      guest: (here) => {
        if (here) {
          seen = true;
          clearAway();
          return patch({ guestAway: false });
        }
        // Never before the guest was seen once (an older guest screen
        // tracks nothing).
        if (!seen || awayTimer !== null) return;
        awayTimer = setTimeout(() => {
          awayTimer = null;
          patch({ guestAway: true });
          // The server may already count it: read now for its countdown.
          latest.current();
        }, AWAY_AFTER_MS);
      },
      joined: (j) => {
        if (!j) clearAway();
        patch(j ? { joined: true } : { joined: false, guestAway: false });
      },
    });
    link.current = live;
    live.start();
    const onVisible = () => {
      if (document.visibilityState === "visible") live.visible();
    };
    const onOnline = () => live.visible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      clearAway();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      if (link.current === live) link.current = null;
      live.stop();
    };
  }, [valid]);

  const typing = useCallback((t: Typing) => link.current?.typing(t) ?? false, []);
  if (!valid || state.topic !== valid) return { joined: false, guestAway: false, typing };
  return { joined: state.joined, guestAway: state.guestAway, typing };
}
