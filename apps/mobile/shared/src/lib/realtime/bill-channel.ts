// THE BILL'S TOPIC ON THE PHONE (MESITA-5939; the server side is MESITA-5740,
// the web guest's is MESITA-5780, the waiter's page MESITA-5812).
//
// consumer-pay-code-get answers `bill.topic`, `bill:<channel_key>`, while the
// bill runs and the flag `bill_realtime` is on. The topic is PUBLIC (the
// waiter's page has no session); its key is 128 random bits only the bill's
// two doors hand out. Three things travel on it:
//
//   "change"  { version }  the DATABASE at commit, when the bill changes. A
//             nudge: the screen re-reads consumer-pay-code-get, which decides.
//   "typing"  { bill_cents, tip_cents, step }  the waiter's page while the
//             waiter types: the only path the typed digits take. A preview,
//             never the bill.
//   presence  each side tracks `{ side: "guest" | "waiter" }`. The waiter gone
//             is the screen's "Reconnecting…"; it never ends anything.
//
// It sits on the app's one socket beside the guest's `user:<id>` channel.
// Like LiveChannel: realtime-js rejoins a dropped socket by itself, every
// rejoin re-reads once, a channel the server closed opens again with backoff,
// and a channel a stop() removed is never joined again (removalOf).
//
// Framework-free on purpose: use-live-bill.ts wires it to React; the test
// drives it with a fake client.

import { RETRY_FIRST_MS, RETRY_MAX_MS, removalOf, removeNow, type ChannelStatus, type Clock } from "./live-channel";

/** The database's event on a bill topic (server: internal.realtime_bill_send). */
export const BILL_EVENT = "change";
/** The waiter page's preview of the digits being typed. */
export const BILL_TYPING_EVENT = "typing";

export type BillSide = "guest" | "waiter";

/** The digits the waiter is typing, as the waiter's page broadcasts them. */
export type BillTypingPreview = { billCents: number; tipCents: number; step: "bill" | "tip" };

const BILL_TOPIC = /^bill:[0-9a-f]{32}$/;
/** No preview is larger than this: a forged event can only move digits. */
const MAX_PREVIEW_CENTS = 100_000_000;

/** A topic the server could have answered, or null. */
export function billTopicOrNull(topic: unknown): string | null {
  return typeof topic === "string" && BILL_TOPIC.test(topic) ? topic : null;
}

function record(payload: unknown): Record<string, unknown> | null {
  return payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
}

/** `{ version }` as a version, or null. */
export function billVersionFrom(payload: unknown): number | null {
  const v = record(payload)?.version;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

function cents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_PREVIEW_CENTS ? v : null;
}

/** `{ bill_cents, tip_cents, step }` as a preview, or null. */
export function billTypingFrom(payload: unknown): BillTypingPreview | null {
  const p = record(payload);
  if (!p) return null;
  const billCents = cents(p.bill_cents);
  const tipCents = cents(p.tip_cents);
  if (billCents === null || tipCents === null || (p.step !== "bill" && p.step !== "tip")) return null;
  return { billCents, tipCents, step: p.step };
}

/** Whether `side` is on the topic in a presence state (by its meta, not its key). */
export function sidePresent(state: Record<string, unknown> | null | undefined, side: BillSide): boolean {
  if (!state || typeof state !== "object") return false;
  return Object.values(state).some((metas) => Array.isArray(metas) && metas.some((m) => record(m)?.side === side));
}

/** The slice of a public RealtimeChannel this file uses. */
export type BillChannelLike = {
  on(type: "broadcast", filter: { event: string }, callback: (message: { payload?: unknown }) => void): BillChannelLike;
  on(type: "presence", filter: { event: "sync" }, callback: () => void): BillChannelLike;
  subscribe(callback: (status: ChannelStatus, err?: Error) => void): unknown;
  presenceState(): Record<string, unknown>;
  track(payload: Record<string, unknown>): Promise<unknown>;
};

/** The slice of a SupabaseClient this file uses. */
export type BillClientLike = {
  channel(topic: string, opts: { config: { private: false; presence: { key: string } } }): BillChannelLike;
  removeChannel(channel: BillChannelLike): unknown;
};

export type BillChannelHandlers = {
  /** The bill changed (a version), or the channel came back and events may
   *  have been missed (null): re-read either way. */
  change(version: number | null): void;
  /** The waiter's digits, as typed. */
  typing(preview: BillTypingPreview): void;
  /** Whether the waiter is on the topic now. */
  presence(waiterHere: boolean): void;
  /** The channel joined or left. */
  joined(joined: boolean): void;
};

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** One bill topic, joined as the guest. Call start() once and stop() for good. */
export class BillChannel {
  private channel: BillChannelLike | null = null;
  private stopped = false;
  private everSubscribed = false;
  private subscribed = false;
  private retryMs = RETRY_FIRST_MS;
  private retryTimer: unknown = null;
  private waitingFor: Promise<unknown> | null = null;

  constructor(
    private readonly client: BillClientLike,
    private readonly topic: string,
    private readonly handlers: BillChannelHandlers,
    private readonly clock: Clock = realClock,
  ) {}

  start(): void {
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.waitingFor = null;
    this.cancelRetry();
    const channel = this.channel;
    this.channel = null;
    this.setSubscribed(false);
    if (channel) removeNow(this.client, channel);
  }

  get isSubscribed(): boolean {
    return this.subscribed;
  }

  private open() {
    if (this.stopped || this.channel || this.waitingFor) return;
    const channel = this.client.channel(this.topic, { config: { private: false, presence: { key: "guest" } } });
    // The app left the front and came back within a second: realtime-js may
    // still hand back the channel it is leaving. Never join that one.
    const leaving = removalOf(channel);
    if (leaving) {
      if (leaving === "gone") {
        this.scheduleRetry();
        return;
      }
      this.waitingFor = leaving;
      void leaving.then(() => {
        if (this.waitingFor !== leaving) return;
        this.waitingFor = null;
        this.open();
      });
      return;
    }
    channel
      .on("broadcast", { event: BILL_EVENT }, (message) => {
        if (this.channel !== channel) return;
        const version = billVersionFrom(message?.payload);
        if (version !== null) this.call(() => this.handlers.change(version));
      })
      .on("broadcast", { event: BILL_TYPING_EVENT }, (message) => {
        if (this.channel !== channel) return;
        const preview = billTypingFrom(message?.payload);
        if (preview) this.call(() => this.handlers.typing(preview));
      })
      .on("presence", { event: "sync" }, () => {
        if (this.channel !== channel) return;
        const here = sidePresent(channel.presenceState(), "waiter");
        this.call(() => this.handlers.presence(here));
      });
    this.channel = channel;
    channel.subscribe((status, err) => {
      if (this.stopped || this.channel !== channel) return;
      if (status === "SUBSCRIBED") {
        this.setSubscribed(true);
        this.retryMs = RETRY_FIRST_MS;
        // The guest is here: the waiter's "Reconnecting…" clears, and the
        // waiter's page sends its digits again.
        void channel.track({ side: "guest" }).catch((e: unknown) => console.warn("[realtime] track failed:", e));
        if (this.everSubscribed) this.call(() => this.handlers.change(null));
        this.everSubscribed = true;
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

  private cancelRetry() {
    if (this.retryTimer === null) return;
    this.clock.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}
