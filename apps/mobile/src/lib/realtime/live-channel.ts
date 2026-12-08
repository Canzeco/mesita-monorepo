// THE GUEST'S ONE REALTIME CHANNEL ON THE PHONE (MESITA-5814, the web's
// MESITA-5731; spec L1, rule 10).
//
// One private Broadcast topic per signed-in guest, `user:<auth user id>`. The
// server side is MESITA-5700 (supabase/functions/_shared/core/realtime.ts
// publishes; a policy on realtime.messages admits only that guest). This
// folder is the ONLY place in the phone app that opens a channel: a screen
// listens through useLiveEvent(kind, handler), so a guest holds one socket
// with one channel on it whatever screens are open (no-other-channel.test.ts).
// While a Social feed is open a second channel on the same socket joins the
// shared `feed:all` (MESITA-5798).
//
// An event is a nudge, never data: `{ kind, id? }` says "something of this
// kind changed" and the screen re-reads through its Edge Function. Anything
// else that arrives is dropped here.
//
// Events sent while the channel was away are lost, so after every rejoin
// every listener hears one `resync`: re-read once. The provider stops the
// channel when the app leaves the front and opens a fresh one when it comes
// back (provider.tsx); this file knows nothing of the app's state.
//
// Framework-free on purpose: the provider wires it to React, the test drives
// it with a fake client.

/** The Broadcast event name every guest topic carries (server: USER_EVENT). */
export const USER_EVENT = "change";

/** What a listener hears: an event, or "you may have missed some, re-read". */
export type LiveEvent = {
  kind: string;
  /** The changed row's uuid, when one row changed. */
  id?: string;
  /** True when this is a re-read after time away, not a real event. */
  resync: boolean;
};

export type LiveHandler = (event: LiveEvent) => void;

/** The subscribe statuses supabase-js reports. */
export type ChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

/** The slice of a RealtimeChannel this file uses. */
export type ChannelLike = {
  on(type: "broadcast", filter: { event: string }, callback: (message: { payload?: unknown }) => void): ChannelLike;
  subscribe(callback: (status: ChannelStatus, err?: Error) => void): unknown;
};

/** The slice of a SupabaseClient this file uses. */
export type RealtimeClientLike = {
  channel(topic: string, opts: { config: { private: true } }): ChannelLike;
  removeChannel(channel: ChannelLike): unknown;
  realtime: { setAuth(token?: string | null): Promise<void> };
};

/** Timers, injectable so the test controls time. */
export type Clock = {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** First retry after the server closed the channel; doubles up to the cap. */
export const RETRY_FIRST_MS = 1_000;
export const RETRY_MAX_MS = 30_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = /^[a-z][a-z0-9_]{0,39}$/;

/** The one private topic of a signed-in guest (server: userTopic). */
export function userTopic(userId: string): string {
  return `user:${userId.toLowerCase()}`;
}

/** The Social feeds' one shared topic (MESITA-5798; server: FEED_TOPIC). */
export const FEED_TOPIC = "feed:all";

/** The kind every feed:all event carries (server: FEED_KIND). */
export const FEED_KIND = "feed";

/** A Broadcast payload as an event, or null when it is not `{ kind, id? }`. */
export function liveEventFrom(payload: unknown): LiveEvent | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { kind, id } = payload as Record<string, unknown>;
  if (typeof kind !== "string" || !KIND.test(kind)) return null;
  if (id === undefined || id === null) return { kind, resync: false };
  if (typeof id !== "string" || !UUID.test(id)) return null;
  return { kind, id: id.toLowerCase(), resync: false };
}

/** Listeners by kind, and whether the channel is joined. Lives as long as the
 *  provider, across channels. */
export class LiveListeners {
  private byKind = new Map<string, Set<LiveHandler>>();
  private joined = false;
  private watchers = new Set<() => void>();

  /** Whether events can arrive right now. A screen that polls only as a
   *  fallback polls while this is false. */
  get live(): boolean {
    return this.joined;
  }

  setLive(joined: boolean): void {
    if (this.joined === joined) return;
    this.joined = joined;
    for (const watcher of [...this.watchers]) watcher();
  }

  /** Hear every change of `live`; returns the unsubscribe. */
  watchLive(watcher: () => void): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }

  add(kind: string, handler: LiveHandler): () => void {
    let set = this.byKind.get(kind);
    if (!set) {
      set = new Set();
      this.byKind.set(kind, set);
    }
    const mine = set;
    mine.add(handler);
    return () => {
      mine.delete(handler);
      if (mine.size === 0 && this.byKind.get(kind) === mine) this.byKind.delete(kind);
    };
  }

  /** One event to the listeners of its kind. A throwing listener is logged. */
  emit(event: LiveEvent): void {
    for (const handler of [...(this.byKind.get(event.kind) ?? [])]) call(handler, event);
  }

  /** Every listener re-reads once. */
  resync(): void {
    for (const [kind, set] of this.byKind) {
      for (const handler of [...set]) call(handler, { kind, resync: true });
    }
  }
}

function call(handler: LiveHandler, event: LiveEvent) {
  try {
    handler(event);
  } catch (err) {
    console.error("[realtime] a listener threw:", err);
  }
}

// ── Removed channels (MESITA-5891) ──────────────────────────────────────────
//
// realtime-js keeps a removed channel in its list until the server answers
// the leave, and channel(topic) hands that same channel back meanwhile. The
// phone stops its channel on every trip to the background and opens a new one
// on the way back, often within a second: without this, the new LiveChannel
// would join the dying channel and hear nothing. Every channel a stop()
// removes is remembered here (weakly), with its removal while it runs.

const removed = new WeakSet<object>();
const removing = new WeakMap<object, Promise<unknown>>();

/** A channel a stop() removed: never joined again. While its removal runs,
 *  the promise that settles when it is done; once done, "gone" (ask later).
 *  Null for a live channel. The bill's channel shares this (MESITA-5939). */
export function removalOf(channel: object): Promise<unknown> | "gone" | null {
  if (!removed.has(channel)) return null;
  return removing.get(channel) ?? "gone";
}

/** Remove a channel now and remember it as dead (see removalOf). */
export function removeNow<C extends object>(client: { removeChannel(channel: C): unknown }, channel: C): void {
  removed.add(channel);
  let done: Promise<unknown>;
  try {
    done = Promise.resolve(client.removeChannel(channel));
  } catch (err) {
    done = Promise.reject(err);
  }
  const settled = done
    .catch((err: unknown) => {
      console.error("[realtime] removeChannel failed:", err);
    })
    .finally(() => {
      removing.delete(channel);
    });
  removing.set(channel, settled);
}

/**
 * One private channel: joins its topic and hands each event to its
 * listeners. realtime-js reconnects a dropped socket and rejoins by itself,
 * and reports each rejoin as SUBSCRIBED again: every SUBSCRIBED after the
 * first tells every listener to re-read once. A channel the server closes is
 * not rejoined by the library, so this opens a fresh one, with backoff.
 */
export class LiveChannel {
  private channel: ChannelLike | null = null;
  private stopped = false;
  private everSubscribed = false;
  private subscribed = false;
  private retryMs = RETRY_FIRST_MS;
  private retryTimer: unknown = null;
  private waitingFor: Promise<unknown> | null = null;

  constructor(
    private readonly client: RealtimeClientLike,
    private readonly topic: string,
    private readonly listeners: LiveListeners,
    /** Told each time the channel becomes joined or stops being joined. */
    private readonly onJoined: (joined: boolean) => void = () => {},
    private readonly clock: Clock = realClock,
  ) {}

  /** Open the channel. Call once. */
  start(): void {
    this.open();
  }

  /** Close the channel for good (background, sign-out, flag off, unmount).
   *  Removing the last channel also closes the socket (realtime-js). */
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
    const channel = this.client.channel(this.topic, { config: { private: true } });
    // A channel a stop() removed is dead even while realtime-js still hands
    // it back: never join it. Wait for its removal, then ask again; one still
    // handed back after its removal finished is asked for later, with backoff.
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
    channel.on("broadcast", { event: USER_EVENT }, (message) => {
      if (this.channel !== channel) return;
      const event = liveEventFrom(message?.payload);
      if (event) this.listeners.emit(event);
    });
    this.channel = channel;
    // A private join carries the guest's token: hand Realtime the current
    // session's before the join goes out (supabase-js keeps it fresh after).
    void this.client.realtime.setAuth().then(
      () => this.join(channel),
      (err: unknown) => {
        console.error("[realtime] setAuth failed:", err);
        this.join(channel);
      },
    );
  }

  private join(channel: ChannelLike) {
    if (this.stopped || this.channel !== channel) return;
    channel.subscribe((status, err) => {
      if (this.stopped || this.channel !== channel) return;
      if (status === "SUBSCRIBED") {
        this.setSubscribed(true);
        this.retryMs = RETRY_FIRST_MS;
        if (this.everSubscribed) this.listeners.resync();
        this.everSubscribed = true;
        return;
      }
      this.setSubscribed(false);
      if (status === "CLOSED") {
        this.channel = null;
        this.scheduleRetry();
        return;
      }
      // CHANNEL_ERROR or TIMED_OUT: realtime-js rejoins on its own.
      console.warn(`[realtime] ${status}`, err ?? "");
    });
  }

  private setSubscribed(joined: boolean) {
    if (this.subscribed === joined) return;
    this.subscribed = joined;
    this.listeners.setLive(joined);
    try {
      this.onJoined(joined);
    } catch (err) {
      console.error("[realtime] onJoined threw:", err);
    }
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

/** A sleep that an event can end early (MESITA-5814): the voucher purchase
 *  waits on it, so a `purchase` event reads the status at once instead of at
 *  the end of the wait. `wake()` ends every sleep running now. */
export function wakeableSleep(clock: Clock = realClock): { sleep: (ms: number) => Promise<void>; wake: () => void } {
  const sleepers = new Set<() => void>();
  return {
    sleep: (ms) =>
      new Promise<void>((resolve) => {
        let timer: unknown = null;
        const done = () => {
          if (!sleepers.delete(done)) return;
          if (timer !== null) clock.clearTimeout(timer);
          resolve();
        };
        sleepers.add(done);
        timer = clock.setTimeout(done, ms);
      }),
    wake: () => {
      for (const done of [...sleepers]) done();
    },
  };
}
