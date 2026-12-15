import {
  LiveChannel,
  LiveListeners,
  USER_EVENT,
  liveEventFrom,
  userTopic,
  wakeableSleep,
  type ChannelLike,
  type ChannelStatus,
  type Clock,
  type LiveEvent,
  type RealtimeClientLike,
} from "./live-channel";

// MESITA-5814: the phone's one channel. A guest holds one channel per topic,
// a channel the app closed is never joined again, a rejoin re-reads, and a
// wake ends the waits running now.

const GUEST = "0b8a3c1e-1111-4222-8333-944455556666";

type FakeChannel = ChannelLike & {
  topic: string;
  emit: (payload: unknown) => void;
  status: (s: ChannelStatus) => void;
  joined: boolean;
};

function fakeClient() {
  const listed: FakeChannel[] = [];
  const made: FakeChannel[] = [];
  let finishRemoval: (() => void) | null = null;
  const client: RealtimeClientLike & { removeChannel: jest.Mock } = {
    channel(topic) {
      // realtime-js hands back a listed channel of the same topic.
      const old = listed.find((c) => c.topic === topic);
      if (old) return old;
      let onMessage: ((m: { payload?: unknown }) => void) | null = null;
      let onStatus: ((s: ChannelStatus) => void) | null = null;
      const ch: FakeChannel = {
        topic,
        joined: false,
        on(_type, _filter, cb) {
          expect(_filter.event).toBe(USER_EVENT);
          onMessage = cb;
          return ch;
        },
        subscribe(cb) {
          ch.joined = true;
          onStatus = cb;
          return ch;
        },
        emit: (payload) => onMessage?.({ payload }),
        status: (s) => onStatus?.(s),
      };
      listed.push(ch);
      made.push(ch);
      return ch;
    },
    removeChannel: jest.fn(
      (ch: ChannelLike) =>
        new Promise<void>((resolve) => {
          // Stays listed until the server answers the leave.
          finishRemoval = () => {
            listed.splice(listed.indexOf(ch as FakeChannel), 1);
            resolve();
          };
        }),
    ),
    realtime: { setAuth: async () => {} },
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

test("a payload is an event only as { kind, id? }", () => {
  expect(liveEventFrom({ kind: "balance", id: GUEST.toUpperCase() })).toEqual({ kind: "balance", id: GUEST, resync: false });
  expect(liveEventFrom({ kind: "notification" })).toEqual({ kind: "notification", resync: false });
  for (const bad of [null, [], "x", { kind: "Bad" }, { kind: "balance", id: "nope" }, { kind: 3 }]) {
    expect(liveEventFrom(bad)).toBeNull();
  }
  expect(userTopic(GUEST.toUpperCase())).toBe(`user:${GUEST}`);
});

test("one channel hands its events to their kind, and a rejoin re-reads once", async () => {
  const { client, made } = fakeClient();
  const listeners = new LiveListeners();
  const heard: LiveEvent[] = [];
  listeners.add("reservation", (e) => heard.push(e));
  const live = new LiveChannel(client, userTopic(GUEST), listeners);
  live.start();
  await tick();
  expect(made).toHaveLength(1);
  made[0]!.status("SUBSCRIBED");
  expect(listeners.live).toBe(true);
  made[0]!.emit({ kind: "reservation", id: GUEST });
  made[0]!.emit({ kind: "balance", id: GUEST });
  made[0]!.emit({ junk: true });
  expect(heard).toEqual([{ kind: "reservation", id: GUEST, resync: false }]);
  // A dropped socket: realtime-js rejoins, the screen re-reads once.
  made[0]!.status("CHANNEL_ERROR");
  expect(listeners.live).toBe(false);
  made[0]!.status("SUBSCRIBED");
  expect(heard.at(-1)).toEqual({ kind: "reservation", resync: true });
  expect(heard).toHaveLength(2);
  live.stop();
  expect(client.removeChannel).toHaveBeenCalledTimes(1);
  expect(listeners.live).toBe(false);
});

test("a channel the server closed is opened afresh after a wait", async () => {
  const { client, made, listed } = fakeClient();
  const clock = fakeClock();
  const live = new LiveChannel(client, userTopic(GUEST), new LiveListeners(), undefined, clock);
  live.start();
  await tick();
  made[0]!.status("CLOSED");
  listed.splice(0); // realtime-js already dropped it
  clock.run();
  await tick();
  expect(made).toHaveLength(2);
  live.stop();
});

test("back in front at once: the dying channel is never joined, a fresh one is (MESITA-5891)", async () => {
  const { client, made, answerLeave } = fakeClient();
  const listeners = new LiveListeners();
  const first = new LiveChannel(client, userTopic(GUEST), listeners);
  first.start();
  await tick();
  made[0]!.status("SUBSCRIBED");
  // To the background and straight back: stop, then a new channel for the same topic.
  first.stop();
  const second = new LiveChannel(client, userTopic(GUEST), listeners);
  second.start();
  await tick();
  // realtime-js handed back the dying channel: not subscribed again.
  expect(made).toHaveLength(1);
  answerLeave();
  await tick();
  await tick();
  expect(made).toHaveLength(2);
  expect(made[1]!.joined).toBe(true);
  made[1]!.status("SUBSCRIBED");
  expect(listeners.live).toBe(true);
  second.stop();
});

test("a stopped channel hears nothing more", async () => {
  const { client, made } = fakeClient();
  const listeners = new LiveListeners();
  const heard = jest.fn();
  listeners.add("notification", heard);
  const live = new LiveChannel(client, userTopic(GUEST), listeners);
  live.start();
  await tick();
  made[0]!.status("SUBSCRIBED");
  live.stop();
  made[0]!.emit({ kind: "notification", id: GUEST });
  made[0]!.status("SUBSCRIBED");
  expect(heard).not.toHaveBeenCalled();
  expect(listeners.live).toBe(false);
});

test("a wake ends every sleep running now, and only those", async () => {
  const clock = fakeClock();
  const { sleep, wake } = wakeableSleep(clock);
  const ended: string[] = [];
  void sleep(10_000).then(() => ended.push("a"));
  void sleep(10_000).then(() => ended.push("b"));
  wake();
  await tick();
  expect(ended.sort()).toEqual(["a", "b"]);
  void sleep(10_000).then(() => ended.push("c"));
  await tick();
  expect(ended).toHaveLength(2);
  clock.run();
  await tick();
  expect(ended).toContain("c");
});
