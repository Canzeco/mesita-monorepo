// The guest's Pay Bill screen on its bill's topic (MESITA-5939), the phone's
// side of bill-channel.ts.
//
// `topic` is consumer-pay-code-get's `bill.topic`: null (the flag off, the
// bill over, an older server) opens nothing and the screen runs on its timed
// read. The channel is open only while the app is in front, as the guest's
// own channel (provider.tsx): the background closes it, and back in front a
// fresh one joins and the screen re-reads once. `onChange` hears every
// { version } and every rejoin.
//
// Returns:
//   joined      the channel is joined now.
//   typing      the waiter's last broadcast digits on this topic, or null.
//   waiterAway  the waiter was on the topic and has been gone AWAY_AFTER_MS:
//               the amber "Reconnecting…". Never before the waiter was seen
//               once, and never while this side's channel is away.

import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { supabase } from "@/lib/supabase";

import { BillChannel, billTopicOrNull, type BillClientLike, type BillTypingPreview } from "./bill-channel";

/** A presence gap shorter than this draws nothing (a rejoin, a blip). */
export const AWAY_AFTER_MS = 1000;

export type LiveBill = { joined: boolean; typing: BillTypingPreview | null; waiterAway: boolean };

const NONE: LiveBill = { joined: false, typing: null, waiterAway: false };

// The app's one client, so the bill's channel rides the guest's one socket.
const client = supabase as unknown as BillClientLike;

export function useLiveBill(topic: string | null | undefined, onChange: (version: number | null) => void): LiveBill {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  const [front, setFront] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setFront(state !== "background"));
    return () => sub.remove();
  }, []);

  const [state, setState] = useState<LiveBill & { topic: string | null }>({ ...NONE, topic: null });
  const valid = billTopicOrNull(topic);
  const open = valid !== null && front;

  useEffect(() => {
    if (!open || !valid) return;
    let seen = false;
    let awayTimer: ReturnType<typeof setTimeout> | null = null;
    const clearAway = () => {
      if (awayTimer !== null) clearTimeout(awayTimer);
      awayTimer = null;
    };
    const patch = (p: Partial<LiveBill>) => setState((s) => ({ ...(s.topic === valid ? s : NONE), ...p, topic: valid }));
    const live = new BillChannel(client, valid, {
      change: (v) => latest.current(v),
      typing: (t) => patch({ typing: t }),
      presence: (here) => {
        if (here) {
          seen = true;
          clearAway();
          patch({ waiterAway: false });
          return;
        }
        if (!seen || awayTimer !== null) return;
        awayTimer = setTimeout(() => {
          awayTimer = null;
          patch({ waiterAway: true });
          // The server may already know: read now for its countdown.
          latest.current(null);
        }, AWAY_AFTER_MS);
      },
      joined: (j) => {
        if (!j) clearAway();
        patch(j ? { joined: true } : { joined: false, waiterAway: false });
      },
    });
    live.start();
    return () => {
      clearAway();
      live.stop();
    };
  }, [open, valid]);

  if (!open || state.topic !== valid) return NONE;
  return { joined: state.joined, typing: state.typing, waiterAway: state.waiterAway };
}
