// The guest's one Realtime channel (MESITA-5731): it joins only the guest's
// own private topic, an event reaches the listeners of its kind and nothing
// else, a rejoin makes every listener re-read once, and stop() removes the
// channel (sign-out). A fake client stands in for supabase-js.

import { describe, expect, it, vi } from "vitest";
import {
  HIDDEN_RESYNC_MS,
  LiveChannel,
  LiveListeners,
  RETRY_FIRST_MS,
  USER_EVENT,
  liveEventFrom,
  userTopic,
  type ChannelLike,
  type ChannelStatus,
  type Clock,
  type LiveEvent,
  type RealtimeClientLike,
} from "./live-channel";

const ME = "11111111-2222-4333-8444-555555555555";
const ROW = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

type FakeChannel = ChannelLike & {
  topic: string;
  opts: unknown;
  event: string | null;
  deliver(payload: unknown): void;
  status(s: ChannelStatus): void;
  removed: boolean;
};

function fakeClient() {
  const channels: FakeChannel[] = [];
  let connected = true;
  const client = {
    channel(topic: string, opts: unknown) {
      let onMessage: ((m: { payload?: unknown }) => void) | null = null;
      let onStatus: ((s: ChannelStatus) => void) | null = null;
      const ch: FakeChannel = {
        topic,
        opts,
        event: null,
        removed: false,
        on(_type, filter, cb) {
          ch.event = filter.event;
          onMessage = cb;
          return ch;
        },
        subscribe(cb) {
          onStatus = cb;
          return ch;
        },
        deliver(payload) {
          onMessage?.({ payload });
        },
        status(s) {
          onStatus?.(s);
        },
      };
      channels.push(ch);
      return ch;
    },
    removeChannel: vi.fn(async (ch: ChannelLike) => {
      (ch as FakeChannel).removed = true;
      return "ok";
    }),
    realtime: {
      setAuth: vi.fn(async () => {}),
      isConnected: () => connected,
      connect: vi.fn(() => {
        connected = true;
      }),
    },
  } satisfies RealtimeClientLike;
  return {
    client,
    channels,
    drop() {
      connected = false;
    },
  };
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

const flush = () => new Promise((r) => setTimeout(r, 0));

async function started() {
  const fake = fakeClient();
  const time = fakeClock();
  const listeners = new LiveListeners();
  const live = new LiveChannel(
    fake.client,
    userTopic(ME),
    listeners,
    time.clock,
  );
  live.start();
  await flush();
  return { ...fake, ...time, listeners, live };
}

describe("the guest's channel", () => {
  it("joins only the guest's own topic, privately, after setting auth", async () => {
    const { channels, client } = await started();
    expect(channels).toHaveLength(1);
    expect(channels[0].topic).toBe(`user:${ME}`);
    expect(channels[0].opts).toEqual({ config: { private: true } });
    expect(channels[0].event).toBe(USER_EVENT);
    expect(client.realtime.setAuth).toHaveBeenCalledTimes(1);
  });

  it("hands an event to the listeners of its kind only", async () => {
    const { channels, listeners } = await started();
    const heard: LiveEvent[] = [];
    const other: LiveEvent[] = [];
    listeners.add("notification", (e) => heard.push(e));
    listeners.add("credit", (e) => other.push(e));
    channels[0].status("SUBSCRIBED");
    channels[0].deliver({ kind: "notification", id: ROW });
    expect(heard).toEqual([{ kind: "notification", id: ROW, resync: false }]);
    expect(other).toEqual([]);
  });

  it("says when it is joined, so a screen polls only while it is not (MESITA-5803)", async () => {
    const { channels, listeners, live } = await started();
    const changes = vi.fn();
    listeners.watchLive(changes);
    expect(listeners.live).toBe(false);
    channels[0].status("SUBSCRIBED");
    expect(listeners.live).toBe(true);
    channels[0].status("TIMED_OUT");
    expect(listeners.live).toBe(false);
    channels[0].status("SUBSCRIBED");
    expect(listeners.live).toBe(true);
    live.stop();
    expect(listeners.live).toBe(false);
    expect(changes).toHaveBeenCalledTimes(4);
  });

  it("drops anything that is not { kind, id? }", async () => {
    const { channels, listeners } = await started();
    const heard = vi.fn();
    listeners.add("notification", heard);
    channels[0].deliver(null);
    channels[0].deliver({ kind: "Notification" });
    channels[0].deliver({ kind: "notification", id: "not-a-uuid" });
    expect(heard).not.toHaveBeenCalled();
    expect(liveEventFrom({ kind: "credit", amount: 500 })).toEqual({
      kind: "credit",
      resync: false,
    });
  });

  it("does not resync on the first join, and resyncs every listener once on a rejoin", async () => {
    const { channels, listeners } = await started();
    const a: LiveEvent[] = [];
    const b: LiveEvent[] = [];
    listeners.add("notification", (e) => a.push(e));
    listeners.add("reservation", (e) => b.push(e));
    channels[0].status("SUBSCRIBED");
    expect(a).toEqual([]);
    // The socket drops; realtime-js rejoins the same channel by itself.
    channels[0].status("CHANNEL_ERROR");
    channels[0].status("SUBSCRIBED");
    expect(a).toEqual([{ kind: "notification", resync: true }]);
    expect(b).toEqual([{ kind: "reservation", resync: true }]);
    expect(channels).toHaveLength(1);
  });

  it("opens a fresh channel after the server closes it, then resyncs", async () => {
    const { channels, listeners, advance } = await started();
    const heard: LiveEvent[] = [];
    listeners.add("credit", (e) => heard.push(e));
    channels[0].status("SUBSCRIBED");
    channels[0].status("CLOSED");
    expect(channels).toHaveLength(1);
    advance(RETRY_FIRST_MS);
    await flush();
    expect(channels).toHaveLength(2);
    expect(channels[1].topic).toBe(`user:${ME}`);
    channels[1].status("SUBSCRIBED");
    expect(heard).toEqual([{ kind: "credit", resync: true }]);
    // The old channel's late messages are ignored.
    channels[0].deliver({ kind: "credit" });
    expect(heard).toHaveLength(1);
  });

  it("reconnects a dropped socket when the tab returns to view", async () => {
    const { channels, client, drop, live } = await started();
    channels[0].status("SUBSCRIBED");
    drop();
    channels[0].status("CHANNEL_ERROR");
    live.hidden();
    live.visible();
    expect(client.realtime.connect).toHaveBeenCalledTimes(1);
    expect(channels).toHaveLength(1);
  });

  it("resyncs once when the tab returns after a while hidden", async () => {
    const { channels, listeners, live, advance } = await started();
    const heard = vi.fn();
    listeners.add("notification", heard);
    channels[0].status("SUBSCRIBED");
    live.hidden();
    advance(1_000);
    live.visible();
    expect(heard).not.toHaveBeenCalled();
    live.hidden();
    advance(HIDDEN_RESYNC_MS);
    live.visible();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({ kind: "notification", resync: true });
  });

  it("stop() removes the channel and nothing is heard after", async () => {
    const { channels, client, listeners, live, advance } = await started();
    const heard = vi.fn();
    listeners.add("notification", heard);
    channels[0].status("SUBSCRIBED");
    live.stop();
    await flush();
    expect(client.removeChannel).toHaveBeenCalledWith(channels[0]);
    expect(channels[0].removed).toBe(true);
    channels[0].deliver({ kind: "notification" });
    channels[0].status("CLOSED");
    live.visible();
    advance(60_000);
    await flush();
    expect(heard).not.toHaveBeenCalled();
    expect(channels).toHaveLength(1);
  });

  it("a listener that unsubscribes hears nothing more, and one that throws does not stop the others", async () => {
    const { channels, listeners } = await started();
    const gone = vi.fn();
    const after = vi.fn();
    const off = listeners.add("notification", gone);
    listeners.add("notification", () => {
      throw new Error("boom");
    });
    listeners.add("notification", after);
    off();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    channels[0].deliver({ kind: "notification" });
    err.mockRestore();
    expect(gone).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledTimes(1);
  });
});
