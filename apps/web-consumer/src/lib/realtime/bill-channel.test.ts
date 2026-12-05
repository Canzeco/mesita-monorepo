// The guest's side of a bill's public topic (MESITA-5780): a { version } makes
// the screen re-read and nothing else gets through; the waiter's digits are a
// checked preview; the waiter's presence is what the amber reads; a rejoin
// re-reads; a closed channel opens again. A fake client stands in for
// supabase-js. Never a money path: the read decides every amount.

import { describe, expect, it, vi } from "vitest";
import {
  BILL_EVENT,
  BILL_TYPING_EVENT,
  BillChannel,
  billTopicOrNull,
  billTypingFrom,
  billVersionFrom,
  sidePresent,
  type BillChannelHandlers,
  type BillChannelLike,
  type BillClientLike,
} from "./bill-channel";
import { RETRY_FIRST_MS, type ChannelStatus, type Clock } from "./live-channel";

const TOPIC = `bill:${"a1".repeat(16)}`;

type FakeChannel = BillChannelLike & {
  topic: string;
  opts: unknown;
  broadcast(event: string, payload: unknown): void;
  sync(state: Record<string, unknown>): void;
  status(s: ChannelStatus): void;
  tracked: Record<string, unknown>[];
};

function fakeClient() {
  const channels: FakeChannel[] = [];
  const removed: BillChannelLike[] = [];
  const client: BillClientLike = {
    channel(topic, opts) {
      const onBroadcast = new Map<string, (m: { payload?: unknown }) => void>();
      let onSync: (() => void) | null = null;
      let onStatus: ((s: ChannelStatus) => void) | null = null;
      let state: Record<string, unknown> = {};
      const ch = {
        topic,
        opts,
        tracked: [] as Record<string, unknown>[],
        on(type: string, filter: { event: string }, cb: (m?: { payload?: unknown }) => void) {
          if (type === "broadcast") onBroadcast.set(filter.event, cb as (m: { payload?: unknown }) => void);
          else onSync = cb as () => void;
          return ch;
        },
        subscribe(cb: (s: ChannelStatus) => void) {
          onStatus = cb;
          return ch;
        },
        presenceState: () => state,
        track: async (p: Record<string, unknown>) => {
          ch.tracked.push(p);
          return "ok";
        },
        broadcast(event: string, payload: unknown) {
          onBroadcast.get(event)?.({ payload });
        },
        sync(next: Record<string, unknown>) {
          state = next;
          onSync?.();
        },
        status(s: ChannelStatus) {
          onStatus?.(s);
        },
      } as unknown as FakeChannel;
      channels.push(ch);
      return ch;
    },
    removeChannel: (ch) => {
      removed.push(ch);
      return "ok";
    },
  };
  return { client, channels, removed };
}

function fakeClock() {
  let now = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  const clock: Clock = {
    now: () => now,
    setTimeout(fn, ms) {
      const id = next++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimeout(id) {
      timers = timers.filter((t) => t.id !== id);
    },
  };
  return {
    clock,
    advance(ms: number) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
    },
  };
}

function started() {
  const fake = fakeClient();
  const time = fakeClock();
  const h = { change: vi.fn(), typing: vi.fn(), presence: vi.fn(), joined: vi.fn() } satisfies BillChannelHandlers;
  const live = new BillChannel(fake.client, TOPIC, "guest", h, time.clock);
  live.start();
  return { ...fake, ...time, h, live, ch: fake.channels[0] };
}

describe("the payloads", () => {
  it("takes only a bill topic the server could have answered", () => {
    expect(billTopicOrNull(TOPIC)).toBe(TOPIC);
    for (const bad of [null, "", "bill:", "bill:ABC", `user:${"a".repeat(32)}`, `bill:${"a".repeat(31)}`, 7]) expect(billTopicOrNull(bad)).toBeNull();
  });

  it("reads a version and nothing else", () => {
    expect(billVersionFrom({ version: 3 })).toBe(3);
    for (const bad of [null, [], {}, { version: "3" }, { version: -1 }, { version: 1.5 }]) expect(billVersionFrom(bad)).toBeNull();
  });

  it("reads a typing preview only when every field is sound", () => {
    expect(billTypingFrom({ bill_cents: 12_300, tip_cents: 0, step: "tip" })).toEqual({ bill_cents: 12_300, tip_cents: 0, step: "tip" });
    for (const bad of [
      { bill_cents: -1, tip_cents: 0, step: "bill" },
      { bill_cents: 1, tip_cents: 0, step: "total" },
      { bill_cents: 1.2, tip_cents: 0, step: "bill" },
      { bill_cents: 1e12, tip_cents: 0, step: "bill" },
      { tip_cents: 0, step: "bill" },
    ]) expect(billTypingFrom(bad)).toBeNull();
  });

  it("finds a side in a presence state by its meta, not its key", () => {
    expect(sidePresent({ x: [{ side: "waiter", presence_ref: "1" }] }, "waiter")).toBe(true);
    expect(sidePresent({ waiter: [{ side: "guest" }] }, "waiter")).toBe(false);
    expect(sidePresent({}, "waiter")).toBe(false);
    expect(sidePresent(null, "waiter")).toBe(false);
  });
});

describe("the guest on a bill's topic", () => {
  it("joins the topic publicly, keyed as the guest, and tracks itself once joined", async () => {
    const { ch, h } = started();
    expect(ch.topic).toBe(TOPIC);
    expect(ch.opts).toEqual({ config: { private: false, presence: { key: "guest" } } });
    expect(ch.tracked).toEqual([]);
    ch.status("SUBSCRIBED");
    expect(h.joined).toHaveBeenLastCalledWith(true);
    expect(ch.tracked).toEqual([{ side: "guest" }]);
    // The first join is not a resync.
    expect(h.change).not.toHaveBeenCalled();
  });

  it("re-reads on a version and drops anything else", () => {
    const { ch, h } = started();
    ch.status("SUBSCRIBED");
    ch.broadcast(BILL_EVENT, { version: 4 });
    ch.broadcast(BILL_EVENT, { version: "4", amount: 1 });
    ch.broadcast("other", { version: 5 });
    expect(h.change.mock.calls).toEqual([[4]]);
  });

  it("hands on the waiter's digits as a preview", () => {
    const { ch, h } = started();
    ch.broadcast(BILL_TYPING_EVENT, { bill_cents: 500, tip_cents: 50, step: "tip" });
    ch.broadcast(BILL_TYPING_EVENT, { bill_cents: "500" });
    expect(h.typing.mock.calls).toEqual([[{ bill_cents: 500, tip_cents: 50, step: "tip" }]]);
  });

  it("says whether the waiter is on the topic", () => {
    const { ch, h } = started();
    ch.sync({ guest: [{ side: "guest" }], waiter: [{ side: "waiter" }] });
    ch.sync({ guest: [{ side: "guest" }] });
    expect(h.presence.mock.calls).toEqual([[true], [false]]);
  });

  it("re-reads once after a rejoin, and is not joined while away", () => {
    const { ch, h } = started();
    ch.status("SUBSCRIBED");
    ch.status("CHANNEL_ERROR");
    expect(h.joined).toHaveBeenLastCalledWith(false);
    ch.status("SUBSCRIBED");
    expect(h.change.mock.calls).toEqual([[null]]);
    expect(ch.tracked).toHaveLength(2);
  });

  it("opens a fresh channel after the server closes it, with backoff", () => {
    const { ch, channels, advance, h } = started();
    ch.status("SUBSCRIBED");
    ch.status("CLOSED");
    expect(channels).toHaveLength(1);
    advance(RETRY_FIRST_MS - 1);
    expect(channels).toHaveLength(1);
    advance(1);
    expect(channels).toHaveLength(2);
    // Only the fresh channel is heard.
    ch.broadcast(BILL_EVENT, { version: 8 });
    channels[1].broadcast(BILL_EVENT, { version: 9 });
    expect(h.change.mock.calls).toEqual([[9]]);
  });

  it("stops for good: the channel is removed and nothing reopens", async () => {
    const { ch, live, removed, channels, advance, h } = started();
    ch.status("SUBSCRIBED");
    live.stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(removed).toEqual([ch]);
    expect(h.joined).toHaveBeenLastCalledWith(false);
    ch.broadcast(BILL_EVENT, { version: 2 });
    ch.status("CLOSED");
    advance(60_000);
    expect(channels).toHaveLength(1);
    expect(h.change).not.toHaveBeenCalled();
  });
});
