"use client";

// The guest's Pay Bill screen on its bill's topic (MESITA-5780). See
// bill-channel.ts for what the topic carries.
//
// `topic` is consumer-pay-code-get's `bill.topic`: null (flag off, the bill
// over, an older server) opens nothing and the screen polls as before.
// `onChange` hears every { version } and every rejoin: the screen re-reads.
//
// Returns:
//   joined      the channel is joined now; the screen polls fast only while
//               it is not.
//   typing      the waiter's last broadcast digits on this topic, or null.
//   waiterAway  the waiter was on the topic and has been gone for
//               AWAY_AFTER_MS: the amber "Reconnecting…". Never before the
//               waiter was seen once (an older waiter page never tracks
//               presence), and never while this side's channel is away.

import { useEffect, useRef, useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { BillChannel, billTopicOrNull, type BillClientLike, type BillTypingPreview } from "./bill-channel";

/** A presence gap shorter than this draws nothing (a rejoin, a blip). */
export const AWAY_AFTER_MS = 1000;

export type LiveBill = { joined: boolean; typing: BillTypingPreview | null; waiterAway: boolean };

export function useLiveBill(topic: string | null | undefined, onChange: (version: number | null) => void): LiveBill {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  const [state, setState] = useState<LiveBill & { topic: string | null }>({ topic: null, joined: false, typing: null, waiterAway: false });
  const valid = billTopicOrNull(topic);

  useEffect(() => {
    if (!valid) return;
    let client: BillClientLike;
    try {
      client = createBrowserSupabase() as unknown as BillClientLike;
    } catch (err) {
      console.error("[realtime] no Supabase client:", err);
      return;
    }
    let seen = false;
    let awayTimer: ReturnType<typeof setTimeout> | null = null;
    const clearAway = () => {
      if (awayTimer !== null) clearTimeout(awayTimer);
      awayTimer = null;
    };
    const patch = (p: Partial<LiveBill>) => setState((s) => ({ ...(s.topic === valid ? s : { joined: false, typing: null, waiterAway: false }), ...p, topic: valid }));
    const live = new BillChannel(client, valid, "guest", {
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
    const onVisible = () => {
      if (document.visibilityState === "visible") live.visible();
    };
    const onOnline = () => live.visible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      clearAway();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      live.stop();
    };
  }, [valid]);

  if (!valid || state.topic !== valid) return { joined: false, typing: null, waiterAway: false };
  return { joined: state.joined, typing: state.typing, waiterAway: state.waiterAway };
}
