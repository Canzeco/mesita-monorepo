// MESITA-5812: the waiter's page on its bill's topic. Held here: a join that
// fails or closes leaves the page polling (joined false) and opens again;
// typing goes out at most 10 a second, newest wins, never before the join;
// a rejoin asks for a re-read; the guest's presence is read from its side.

import { describe, expect, it } from "vitest";
import { BillLink, billTopicOrNull, type ChannelStatus, type LinkChannel, type LinkClient, type LinkClock, TYPING_EVERY_MS } from "./bill-live";

const TOPIC = `bill:${"a".repeat(32)}`;

function fakeClock() {
  let t = 1_000_000;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: LinkClock = {
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimeout: (h) => void timers.delete(h as number),
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      t = due[1].at;
      due[1].fn();
    }
    t = end;
  };
  return { clock, advance };
}

function fakeClient() {
  const channels: {
    status?: (s: ChannelStatus) => void;
    sync?: () => void;
    change?: () => void;
    presence: Record<string, unknown>;
    sent: Record<string, unknown>[];
    tracked: Record<string, unknown>[];
    opts: unknown;
  }[] = [];
  const client: LinkClient = {
    channel(_topic, opts) {
      const rec = { presence: {} as Record<string, unknown>, sent: [] as Record<string, unknown>[], tracked: [] as Record<string, unknown>[], opts } as (typeof channels)[number];
      channels.push(rec);
      const ch: LinkChannel = {
        on(type: string, filter: { event: string }, cb: (m: { payload?: unknown }) => void) {
          if (type === "presence") rec.sync = cb as () => void;
          else if (filter.event === "change") rec.change = () => cb({ payload: { version: 2 } });
          return ch;
        },
        subscribe(cb) {
          rec.status = cb;
          return ch;
        },
        presenceState: () => rec.presence,
        track: async (p) => void rec.tracked.push(p),
        send: async (m) => void rec.sent.push(m.payload),
      } as LinkChannel;
      return ch;
    },
    removeChannel: () => undefined,
  };
  return { client, channels };
}

function setup() {
  const { clock, advance } = fakeClock();
  const { client, channels } = fakeClient();
  const log = { changes: 0, joined: [] as boolean[], guest: [] as boolean[] };
  const link = new BillLink(client, TOPIC, {
    change: () => void log.changes++,
    guest: (h) => void log.guest.push(h),
    joined: (j) => void log.joined.push(j),
  }, clock);
  link.start();
  return { link, channels, log, advance };
}

describe("billTopicOrNull", () => {
  it("takes only bill:<32 hex>", () => {
    expect(billTopicOrNull(TOPIC)).toBe(TOPIC);
    expect(billTopicOrNull("bill:abc")).toBeNull();
    expect(billTopicOrNull(`user:${"a".repeat(32)}`)).toBeNull();
    expect(billTopicOrNull(null)).toBeNull();
  });
});

describe("BillLink", () => {
  it("joins the public topic as the waiter and tracks its side", async () => {
    const { channels, link } = setup();
    expect(channels[0].opts).toEqual({ config: { private: false, presence: { key: "waiter" }, broadcast: { self: false } } });
    expect(link.typing({ bill_cents: 100, tip_cents: 0, step: "bill" })).toBe(false);
    channels[0].status!("SUBSCRIBED");
    await Promise.resolve();
    expect(channels[0].tracked).toEqual([{ side: "waiter" }]);
    // Nothing typed before the join was queued on the topic.
    expect(channels[0].sent).toEqual([]);
  });

  it("sends at most 10 typing events a second, the newest wins", () => {
    const { channels, link, advance } = setup();
    channels[0].status!("SUBSCRIBED");
    for (let i = 1; i <= 20; i++) {
      expect(link.typing({ bill_cents: i * 100, tip_cents: 0, step: "bill" })).toBe(true);
      advance(10);
    }
    advance(TYPING_EVERY_MS);
    const sent = channels[0].sent;
    // 200 ms of keys: the first at once, then one per 100 ms, the last one last.
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(sent[0]).toEqual({ bill_cents: 100, tip_cents: 0, step: "bill" });
    expect(sent.at(-1)).toEqual({ bill_cents: 2000, tip_cents: 0, step: "bill" });
  });

  it("a join that fails or closes is not joined, and opens again", () => {
    const { channels, link, log, advance } = setup();
    channels[0].status!("CHANNEL_ERROR");
    expect(link.isSubscribed).toBe(false);
    channels[0].status!("SUBSCRIBED");
    expect(log.joined).toEqual([true]);
    channels[0].status!("CLOSED");
    expect(log.joined).toEqual([true, false]);
    expect(link.typing({ bill_cents: 1, tip_cents: 0, step: "bill" })).toBe(false);
    advance(1000);
    expect(channels).toHaveLength(2);
    channels[1].status!("SUBSCRIBED");
    // Back on the topic: events may have been missed, read once.
    expect(log.changes).toBe(1);
  });

  it("re-reads on a change and reads the guest's presence by side", () => {
    const { channels, log } = setup();
    channels[0].status!("SUBSCRIBED");
    channels[0].change!();
    expect(log.changes).toBe(1);
    channels[0].presence = { waiter: [{ side: "waiter" }], guest: [{ side: "guest" }] };
    channels[0].sync!();
    channels[0].presence = { waiter: [{ side: "waiter" }] };
    channels[0].sync!();
    expect(log.guest).toEqual([true, false]);
  });
});
