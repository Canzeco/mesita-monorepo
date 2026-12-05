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
import type { ChannelStatus, Clock } from "./live-channel";

// MESITA-5939: the phone on its bill's public topic. A { version } and a
// rejoin re-read, the waiter's digits arrive checked, the waiter's presence
// is what the amber reads, and a channel the app closed is never joined
// again. Never a money path: the read decides every amount.

const TOPIC = `bill:${"a1".repeat(16)}`;

type FakeChannel = BillChannelLike & {
  topic: string;
  opts: unknown;
  joined: boolean;
  tracked: Record<string, unknown>[];
  broadcast(event: string, payload: unknown): void;
  sync(state: Record<string, unknown>): void;
  status(s: ChannelStatus): void;
};

function fakeClient() {
  const listed: FakeChannel[] = [];
  const made: FakeChannel[] = [];
  let finishRemoval: (() => void) | null = null;
  const client: BillClientLike & { removeChannel: jest.Mock } = {
    channel(topic, opts) {
      // realtime-js hands back a listed channel of the same topic.
      const old = listed.find((c) => c.topic === topic);
      if (old) return old;
      const onBroadcast = new Map<string, (m: { payload?: unknown }) => void>();
      let onSync: (() => void) | null = null;
      let onStatus: ((s: ChannelStatus) => void) | null = null;
      let state: Record<string, unknown> = {};
      const ch = {
        topic,
        opts,
        joined: false,
        tracked: [] as Record<string, unknown>[],
        on(type: string, filter: { event: string }, cb: (m?: { payload?: unknown }) => void) {
          if (type === "broadcast") onBroadcast.set(filter.event, cb as (m: { payload?: unknown }) => void);
          else onSync = cb as () => void;
          return ch;
        },
        subscribe(cb: (s: ChannelStatus) => void) {
          ch.joined = true;
          onStatus = cb;
          return ch;
        },
        presenceState: () => state,
        track: async (p: Record<string, unknown>) => {
          ch.tracked.push(p);
          return "ok";
        },
        broadcast: (event: string, payload: unknown) => onBroadcast.get(event)?.({ payload }),
        sync: (next: Record<string, unknown>) => {
          state = next;
          onSync?.();
        },
        status: (s: ChannelStatus) => onStatus?.(s),
      } as unknown as FakeChannel;
      listed.push(ch);
      made.push(ch);
      return ch;
    },
    removeChannel: jest.fn(
      (ch: BillChannelLike) =>
        new Promise<void>((resolve) => {
          // Stays listed until the server answers the leave.
          finishRemoval = () => {
            listed.splice(listed.indexOf(ch as FakeChannel), 1);
            resolve();
          };
        }),
    ),
  };
  return { client, made, listed, answerLeave: () => finishRemoval?.() };
}

function fakeClock(): Clock & { run: () => void } {
  const timers: (() => void)[] = [];
  return {
    setTimeout: (fn) => {
      timers.push(fn);
      return fn;
    },
    clearTimeout: (h) => {
      const i = timers.indexOf(h as () => void);
      if (i >= 0) timers.splice(i, 1);
    },
    run: () => {
      for (const fn of timers.splice(0)) fn();
    },
  };
}

const tick = () => new Promise((r) => setImmediate(r));

function handlers() {
  return { change: jest.fn(), typing: jest.fn(), presence: jest.fn(), joined: jest.fn() } satisfies BillChannelHandlers;
}

test("the payloads are read only when sound", () => {
  expect(billTopicOrNull(TOPIC)).toBe(TOPIC);
  for (const bad of [null, "", "bill:", "bill:ABC", `user:${"a".repeat(32)}`, `bill:${"a".repeat(31)}`, 7]) expect(billTopicOrNull(bad)).toBeNull();
  expect(billVersionFrom({ version: 3 })).toBe(3);
  for (const bad of [null, [], {}, { version: "3" }, { version: -1 }, { version: 1.5 }]) expect(billVersionFrom(bad)).toBeNull();
  expect(billTypingFrom({ bill_cents: 12_300, tip_cents: 0, step: "tip" })).toEqual({ billCents: 12_300, tipCents: 0, step: "tip" });
  for (const bad of [
    { bill_cents: -1, tip_cents: 0, step: "bill" },
    { bill_cents: 1, tip_cents: 0, step: "total" },
    { bill_cents: 1.2, tip_cents: 0, step: "bill" },
    { bill_cents: 1e12, tip_cents: 0, step: "bill" },
    { tip_cents: 0, step: "bill" },
  ]) expect(billTypingFrom(bad)).toBeNull();
  expect(sidePresent({ x: [{ side: "waiter", presence_ref: "1" }] }, "waiter")).toBe(true);
  expect(sidePresent({ waiter: [{ side: "guest" }] }, "waiter")).toBe(false);
  expect(sidePresent(null, "waiter")).toBe(false);
});

test("joins publicly as the guest, tracks itself, re-reads on a version and hears the digits", () => {
  const { client, made } = fakeClient();
  const h = handlers();
  const live = new BillChannel(client, TOPIC, h);
  live.start();
  const ch = made[0]!;
  expect(ch.opts).toEqual({ config: { private: false, presence: { key: "guest" } } });
  ch.status("SUBSCRIBED");
  expect(h.joined).toHaveBeenLastCalledWith(true);
  expect(ch.tracked).toEqual([{ side: "guest" }]);
  expect(h.change).not.toHaveBeenCalled();
  ch.broadcast(BILL_EVENT, { version: 4 });
  ch.broadcast(BILL_EVENT, { version: "4" });
  ch.broadcast(BILL_TYPING_EVENT, { bill_cents: 500, tip_cents: 50, step: "tip" });
  ch.broadcast(BILL_TYPING_EVENT, { bill_cents: "500" });
  expect(h.change.mock.calls).toEqual([[4]]);
  expect(h.typing.mock.calls).toEqual([[{ billCents: 500, tipCents: 50, step: "tip" }]]);
  ch.sync({ guest: [{ side: "guest" }], waiter: [{ side: "waiter" }] });
  ch.sync({ guest: [{ side: "guest" }] });
  expect(h.presence.mock.calls).toEqual([[true], [false]]);
  // A dropped socket: realtime-js rejoins, the screen re-reads once.
  ch.status("CHANNEL_ERROR");
  expect(h.joined).toHaveBeenLastCalledWith(false);
  ch.status("SUBSCRIBED");
  expect(h.change.mock.calls).toEqual([[4], [null]]);
  live.stop();
  expect(client.removeChannel).toHaveBeenCalledTimes(1);
});

test("a channel the server closed opens afresh after a wait; only the fresh one is heard", () => {
  const { client, made, listed } = fakeClient();
  const clock = fakeClock();
  const h = handlers();
  const live = new BillChannel(client, TOPIC, h, clock);
  live.start();
  made[0]!.status("SUBSCRIBED");
  made[0]!.status("CLOSED");
  listed.splice(0); // realtime-js already dropped it
  clock.run();
  expect(made).toHaveLength(2);
  made[0]!.broadcast(BILL_EVENT, { version: 8 });
  made[1]!.broadcast(BILL_EVENT, { version: 9 });
  expect(h.change.mock.calls).toEqual([[9]]);
  live.stop();
});

test("back in front at once: the dying bill channel is never joined, a fresh one is", async () => {
  const { client, made, answerLeave } = fakeClient();
  const first = new BillChannel(client, TOPIC, handlers());
  first.start();
  made[0]!.status("SUBSCRIBED");
  first.stop();
  const h = handlers();
  const second = new BillChannel(client, TOPIC, h);
  second.start();
  expect(made).toHaveLength(1);
  answerLeave();
  await tick();
  await tick();
  expect(made).toHaveLength(2);
  expect(made[1]!.joined).toBe(true);
  made[1]!.status("SUBSCRIBED");
  expect(h.joined).toHaveBeenLastCalledWith(true);
  second.stop();
});

test("a stopped channel hears nothing more and never reopens", () => {
  const { client, made } = fakeClient();
  const clock = fakeClock();
  const h = handlers();
  const live = new BillChannel(client, TOPIC, h, clock);
  live.start();
  made[0]!.status("SUBSCRIBED");
  live.stop();
  made[0]!.broadcast(BILL_EVENT, { version: 2 });
  made[0]!.status("CLOSED");
  clock.run();
  expect(made).toHaveLength(1);
  expect(h.change).not.toHaveBeenCalled();
});
