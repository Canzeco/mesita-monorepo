// The guest's one Realtime channel (MESITA-5731; spec L1).
//
// One private Broadcast topic per signed-in guest, `user:<auth user id>`
// (the server side is MESITA-5700: supabase/functions/_shared/core/realtime.ts
// publishes, a policy on realtime.messages admits only that guest). This file
// is the ONLY place in the web guest app that opens a channel: every screen
// listens through `useLiveEvent(kind, handler)`, so a guest holds one socket
// with one channel on it whatever screens are open. A test over the source
// (no-other-channel.test.ts) holds that. While a Social feed is open, a
// second channel on the same socket joins the shared `feed:all`
// (MESITA-5798): the provider opens it for useLiveFeed and closes it when the
// last feed leaves.
//
// An event is a nudge, never data: `{ kind, id? }` says "something of this
// kind changed" and the screen re-reads through its Edge Function. Anything
// else that arrives is dropped here.
//
// Events sent while the channel was away are lost, so after every rejoin
// (a dropped socket, a refused or timed-out join, a channel the server
// closed) and when the tab comes back into view after a while, every
// listener hears one `resync`: re-read once.
//
// Framework-free on purpose: RealtimeProvider wires it to React, the test
// drives it with a fake client.

/** The Broadcast event name every guest topic carries (server: USER_EVENT). */
export const USER_EVENT = "change";

/** What a listener hears: an event, or "you may have missed some, re-read". */
export type LiveEvent = {
  kind: string;
  /** The changed row's uuid, when one row changed. */
  id?: string;
  /** True when this is the re-read after a reconnect, not a real event. */
  resync: boolean;
};

export type LiveHandler = (event: LiveEvent) => void;

/** The subscribe statuses supabase-js reports. */
export type ChannelStatus =
  "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

/** The slice of a RealtimeChannel this file uses. */
export type ChannelLike = {
  on(
    type: "broadcast",
    filter: { event: string },
    callback: (message: { payload?: unknown }) => void,
  ): ChannelLike;
  subscribe(callback: (status: ChannelStatus, err?: Error) => void): unknown;
};

/** The slice of a SupabaseClient this file uses. */
export type RealtimeClientLike = {
  channel(topic: string, opts: { config: { private: true } }): ChannelLike;
  removeChannel(channel: ChannelLike): unknown;
  realtime: {
    setAuth(token?: string | null): Promise<void>;
    isConnected(): boolean;
    connect(): void;
  };
};

/** Timers, injectable so the test controls time. */
export type Clock = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as number),
};

/** First retry after a refused or dropped join; doubles up to the cap. */
export const RETRY_FIRST_MS = 1_000;
export const RETRY_MAX_MS = 30_000;
/** Back in view after at least this long hidden: listeners re-read once. */
export const HIDDEN_RESYNC_MS = 10_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = /^[a-z][a-z0-9_]{0,39}$/;

/** The one private topic of a signed-in guest (server: userTopic). */
export function userTopic(userId: string): string {
  return `user:${userId.toLowerCase()}`;
}

/** The Social feeds' one shared topic (MESITA-5798; server: FEED_TOPIC). The
 *  database announces `{ kind: "feed", id: <place id> }` here when a like the
 *  feed shows is written; any signed-in guest may join. */
export const FEED_TOPIC = "feed:all";

/** The kind every feed:all event carries (server: FEED_KIND). */
export const FEED_KIND = "feed";

/** A Broadcast payload as an event, or null when it is not `{ kind, id? }`. */
export function liveEventFrom(payload: unknown): LiveEvent | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const { kind, id } = payload as Record<string, unknown>;
  if (typeof kind !== "string" || !KIND.test(kind)) return null;
  if (id === undefined || id === null) return { kind, resync: false };
  if (typeof id !== "string" || !UUID.test(id)) return null;
  return { kind, id: id.toLowerCase(), resync: false };
}

/** Listeners by kind. Lives as long as the provider, across channels. */
export class LiveListeners {
  private byKind = new Map<string, Set<LiveHandler>>();
  private joined = false;
  private liveWatchers = new Set<() => void>();

  /** Whether the guest's channel is joined right now: events arrive. A
   *  screen that polls only as a fallback polls while this is false
   *  (MESITA-5803). */
  get live(): boolean {
    return this.joined;
  }

  /** Called by the channel when it joins or leaves. */
  setLive(joined: boolean): void {
    if (this.joined === joined) return;
    this.joined = joined;
    for (const watcher of [...this.liveWatchers]) watcher();
  }

  /** Hear every change of `live`; returns the unsubscribe. */
  watchLive(watcher: () => void): () => void {
    this.liveWatchers.add(watcher);
    return () => {
      this.liveWatchers.delete(watcher);
    };
  }

  add(kind: string, handler: LiveHandler): () => void {
    let set = this.byKind.get(kind);
    if (!set) {
      set = new Set();
      this.byKind.set(kind, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0 && this.byKind.get(kind) === set) {
        this.byKind.delete(kind);
      }
    };
  }

  /** One event to the listeners of its kind. A throwing listener is logged. */
  emit(event: LiveEvent): void {
    for (const handler of [...(this.byKind.get(event.kind) ?? [])]) {
      call(handler, event);
    }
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
// the leave, and its channel(topic) hands that same channel back meanwhile.
// A provider that remounts in one commit (a guest_language flip) stops its
// channel and opens a new one for the same topic at once: without this, the
// new LiveChannel would join the dying channel and the guest would hear
// nothing until a reload. Every channel a stop() removes is remembered here
// (weakly), with the removal while it runs, across LiveChannel instances.

/** Every channel a stop() removed: never joined again. */
const removed = new WeakSet<ChannelLike>();
/** The removals still running, by channel. */
const removing = new WeakMap<ChannelLike, Promise<unknown>>();

function removeNow(client: RealtimeClientLike, channel: ChannelLike): void {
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
 * One private channel: joins its topic (the guest's `user:<id>`, or the
 * shared `feed:all`) and hands each event to its listeners. realtime-js reconnects a dropped socket and rejoins a refused
 * or timed-out join by itself (with its own backoff), and reports each rejoin
 * as SUBSCRIBED again: every SUBSCRIBED after the first tells every listener
 * to re-read once. A channel the server closes is not rejoined by the
 * library, so this opens a fresh one, with backoff.
 */
export class LiveChannel {
  private channel: ChannelLike | null = null;
  private stopped = false;
  private everSubscribed = false;
  private subscribed = false;
  private retryMs = RETRY_FIRST_MS;
  private retryTimer: unknown = null;
  private hiddenAt: number | null = null;
  /** The removal of a dead channel of this topic, waited on before opening. */
  private waitingFor: Promise<unknown> | null = null;

  constructor(
    private readonly client: RealtimeClientLike,
    /** The private topic: userTopic(id), or FEED_TOPIC. */
    private readonly topic: string,
    private readonly listeners: LiveListeners,
    private readonly clock: Clock = realClock,
    /** Told each time the channel becomes joined or stops being joined. */
    private readonly onJoined: (joined: boolean) => void = () => {},
  ) {}

  /** Open the channel. Call once. */
  start(): void {
    this.open();
  }

  /** Close the channel for good (sign-out, flag off, unmount). */
  stop(): void {
    this.stopped = true;
    this.waitingFor = null;
    this.cancelRetry();
    const channel = this.channel;
    this.channel = null;
    this.setSubscribed(false);
    // Removed now, not a tick later (MESITA-5891). Removing the last channel
    // also closes the socket (realtime-js).
    if (channel) removeNow(this.client, channel);
  }

  /** Whether the channel is joined right now. */
  get isSubscribed(): boolean {
    return this.subscribed;
  }

  /** The tab went out of view. */
  hidden(): void {
    if (this.hiddenAt === null) this.hiddenAt = this.clock.now();
  }

  /**
   * The tab is back in view, or the browser is back online. A dropped socket
   * reconnects now instead of at the end of its backoff (the rejoin then
   * resyncs); a channel the server closed opens again now; a joined channel
   * that was hidden a while tells its listeners to re-read, since a
   * throttled tab may have missed events.
   */
  visible(): void {
    if (this.stopped) return;
    const hiddenFor =
      this.hiddenAt === null ? 0 : this.clock.now() - this.hiddenAt;
    this.hiddenAt = null;
    if (!this.channel) {
      this.retryMs = RETRY_FIRST_MS;
      this.cancelRetry();
      this.open();
      return;
    }
    if (!this.client.realtime.isConnected()) {
      this.client.realtime.connect();
      return;
    }
    if (this.subscribed && hiddenFor >= HIDDEN_RESYNC_MS) {
      this.listeners.resync();
    }
  }

  private open() {
    if (this.stopped || this.channel || this.waitingFor) return;
    const channel = this.client.channel(this.topic, {
      config: { private: true },
    });
    // A channel a stop() removed is dead even while realtime-js still hands
    // it back for its topic (until the server answers the leave): never join
    // it (MESITA-5891). Wait for the removal, then ask for a fresh one; one
    // that is still handed back after its removal finished is asked for
    // again later, with backoff.
    if (removed.has(channel)) {
      const leaving = removing.get(channel);
      if (!leaving) {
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
        // The server closed it and realtime-js already dropped it: a fresh
        // channel, after a wait.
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
    // The guest's screens read this to poll only while events cannot arrive
    // (useLiveConnected, MESITA-5803).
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
