// A bill's public Realtime topic, as the guest's Pay Bill screen hears it
// (MESITA-5780; the server side is MESITA-5740).
//
// consumer-pay-code-get answers `bill.topic`, `bill:<channel_key>`, while the
// bill runs and the flag `bill_realtime` is on. The topic is PUBLIC (the
// waiter's page has no Supabase session); its key is 128 random bits only the
// bill's two live doors hand out. Three things travel on it:
//
//   "change"  { version }  sent by the DATABASE at commit when the bill
//             changes. A nudge, never the bill: the screen re-reads through
//             consumer-pay-code-get, and that read decides.
//   "typing"  { bill_cents, tip_cents, step }  a client event from the
//             waiter's page while the waiter types (MESITA-5812). A preview
//             only: shown as it arrives, never treated as the bill.
//   presence  each side tracks `{ side: "guest" | "waiter" }`. The waiter
//             missing from the topic is the screen's instant "Reconnecting…".
//             Presence never ends anything: only the server's read does.
//
// The guest's screen joins it on the app's one socket (the browser client is
// a singleton, so this channel sits beside the guest's own `user:<id>` channel
// of RealtimeProvider). A join that fails or a socket that closes leaves the
// screen polling as before, with nothing on screen.
//
// Framework-free on purpose: use-live-bill.ts wires it to React; the test
// drives it with a fake client.

import { RETRY_FIRST_MS, RETRY_MAX_MS, type ChannelStatus, type Clock } from "./live-channel";

/** The database's event on a bill topic (server: internal.realtime_bill_send). */
export const BILL_EVENT = "change";
/** The waiter page's preview of the digits being typed (MESITA-5812). */
export const BILL_TYPING_EVENT = "typing";

export type BillSide = "guest" | "waiter";

/** The digits the waiter is typing, as the waiter's page broadcasts them. */
export type BillTypingPreview = { bill_cents: number; tip_cents: number; step: "bill" | "tip" };

const BILL_TOPIC = /^bill:[0-9a-f]{32}$/;
/** No preview is larger than this: a forged event can only move digits. */
const MAX_PREVIEW_CENTS = 100_000_000;

/** A topic the server could have answered, or null. */
export function billTopicOrNull(topic: unknown): string | null {
  return typeof topic === "string" && BILL_TOPIC.test(topic) ? topic : null;
}

/** `{ version }` as a version, or null when it is not one. */
export function billVersionFrom(payload: unknown): number | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const v = (payload as Record<string, unknown>).version;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

function cents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_PREVIEW_CENTS ? v : null;
}

/** `{ bill_cents, tip_cents, step }` as a preview, or null. */
export function billTypingFrom(payload: unknown): BillTypingPreview | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const bill = cents(p.bill_cents);
  const tip = cents(p.tip_cents);
  if (bill === null || tip === null || (p.step !== "bill" && p.step !== "tip")) return null;
  return { bill_cents: bill, tip_cents: tip, step: p.step };
}

/** Whether `side` is on the topic in a presence state. */
export function sidePresent(state: Record<string, unknown> | null | undefined, side: BillSide): boolean {
  if (!state || typeof state !== "object") return false;
  return Object.values(state).some(
    (metas) =>
      Array.isArray(metas) &&
      metas.some((m) => !!m && typeof m === "object" && (m as Record<string, unknown>).side === side),
  );
}

/** The slice of a public RealtimeChannel this file uses. */
export type BillChannelLike = {
  on(
    type: "broadcast",
    filter: { event: string },
    callback: (message: { payload?: unknown }) => void,
  ): BillChannelLike;
  on(type: "presence", filter: { event: "sync" }, callback: () => void): BillChannelLike;
  subscribe(callback: (status: ChannelStatus, err?: Error) => void): unknown;
  presenceState(): Record<string, unknown>;
  track(payload: Record<string, unknown>): Promise<unknown>;
};

/** The slice of a SupabaseClient this file uses. */
export type BillClientLike = {
  channel(
    topic: string,
    opts: { config: { private: false; presence: { key: string } } },
  ): BillChannelLike;
  removeChannel(channel: BillChannelLike): unknown;
};

export type BillChannelHandlers = {
  /** The bill changed (a version), or the channel came back and events may
   *  have been missed (null): re-read either way. */
  change(version: number | null): void;
  /** The waiter's digits, as typed. */
  typing(preview: BillTypingPreview): void;
  /** Whether the other side is on the topic now. */
  presence(otherHere: boolean): void;
  /** The channel joined or left: poll fast only while it is not joined. */
  joined(joined: boolean): void;
};

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as number),
};

/**
 * One bill topic, joined as one side. realtime-js rejoins a refused or
 * timed-out join and reconnects a dropped socket by itself; every SUBSCRIBED
 * after the first tells the screen to re-read once. A channel the server
 * closed is opened again here, with backoff.
 */
export class BillChannel {
  private channel: BillChannelLike | null = null;
  private stopped = false;
  private everSubscribed = false;
  private subscribed = false;
  private retryMs = RETRY_FIRST_MS;
  private retryTimer: unknown = null;
  private readonly other: BillSide;

  constructor(
    private readonly client: BillClientLike,
    private readonly topic: string,
    private readonly side: BillSide,
    private readonly handlers: BillChannelHandlers,
    private readonly clock: Clock = realClock,
  ) {
    this.other = side === "guest" ? "waiter" : "guest";
  }

  start(): void {
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.cancelRetry();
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
    this.cancelRetry();
    this.open();
  }

  get isSubscribed(): boolean {
    return this.subscribed;
  }

  private open() {
    if (this.stopped || this.channel) return;
    const channel = this.client.channel(this.topic, {
      config: { private: false, presence: { key: this.side } },
    });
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
        const here = sidePresent(channel.presenceState(), this.other);
        this.call(() => this.handlers.presence(here));
      });
    this.channel = channel;
    channel.subscribe((status, err) => {
      if (this.stopped || this.channel !== channel) return;
      if (status === "SUBSCRIBED") {
        this.setSubscribed(true);
        this.retryMs = RETRY_FIRST_MS;
        // This side is here: the other screen's "Reconnecting…" clears.
        void channel.track({ side: this.side }).catch((e: unknown) => console.warn("[realtime] track failed:", e));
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
