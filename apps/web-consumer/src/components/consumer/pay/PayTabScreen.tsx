"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { href } from "@/lib/routes/href";
import { goBack, navigateTo } from "@/lib/navigate";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { locationSnapshot } from "@/lib/use-user-location";
import { PayHeadContext, TicketHeader, type PayHead } from "./pay-flow";
import { TabView, type CloseAction, type TabStart } from "./TabView";
import { usePayPlaces } from "./use-pay-places";

// A BILL BY ITS ID (TabView.tsx), at /pay/bill/<id>: the waiter-led flow's
// receipt and an open visit. /pay/place/<placeId> is a door to the QR,
// /pay/code (MESITA-4823). The guest-led tab, /pay/join and the waiter's code
// form left with MESITA-5238.
//
// Back and Done land where the guest came from (goBack), or on the Pay list
// when the bill was opened from outside the app.

export function PayTabScreen({ start }: { start: TabStart }) {
  const router = useRouter();
  const getSupabase = useLazyBrowserSupabase();
  // The places (for a place's photo).
  // A fix already in hand gives the distance on Open (MESITA-3861); none is asked here.
  const [at] = useState(() => {
    const c = typeof window === "undefined" ? null : locationSnapshot().coords;
    return c
      ? {
          lat: Math.round(c.lat * 1000) / 1000,
          lng: Math.round(c.lng * 1000) / 1000,
        }
      : null;
  });
  const { places } = usePayPlaces(at);
  const leave = () => goBack(router);
  // MESITA-3715: on the guest's steps the back arrow steps back first.
  const stepBack = useRef<(() => boolean) | null>(null);
  const registerBack = useCallback((back: (() => boolean) | null) => {
    stepBack.current = back;
  }, []);
  const back = () => {
    if (!stepBack.current?.()) leave();
  };
  // THE STEP'S ✕ (MESITA-3880, at the header's right since MESITA-4600):
  // the step registers what ✕ does and what it is called together
  // (MESITA-6053), so a screen reader hears "Cancel this bill" only while
  // ✕ asks to cancel one, and "Close" once the bill is done.
  const close = useRef<(() => void) | null>(null);
  const [closeLabel, setCloseLabel] = useState<string | null>(null);
  const registerClose = useCallback((c: CloseAction | null) => {
    close.current = c?.run ?? null;
    setCloseLabel(c?.label ?? null);
  }, []);

  // The screen's title and whether ← steps back (MESITA-4600): each step
  // says it; no place name or photo (Pato: "don't even mention the place").
  const [head, setHead] = useState<PayHead | null>(null);

  return (
    <PayHeadContext.Provider value={setHead}>
      {/* ONE CLEAN TICKET (MESITA-4600): the picker's header on every step,
          the question at the left, ✕ at the right; ← only where it steps
          back. It was Screen's centred "Pay at [photo] Name" (MESITA-4122). */}
      <div className="bg-card flex h-full min-h-0 flex-1 flex-col">
        <TicketHeader
          title={head?.title ?? "Pay"}
          onBack={!head || head.back ? back : undefined}
          onClose={closeLabel !== null ? () => close.current?.() : undefined}
          closeLabel={closeLabel ?? "Close"}
        />
        {/* MESITA-3739: white, no tab bar, and a fixed height chain down to
          each step's flexible part. A guest step's body scrolls only when its
          one centred group does not fit (MESITA-4061); the footer never moves. */}
        <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <TabView
              start={start}
              getSupabase={getSupabase}
              // Done lands on Pay itself, never the list to pay again (Pato,
              // MESITA-4892: "redirect me to the MAIN pay page").
              onDone={() => navigateTo(router, href("pay"), { replace: true, motion: "none" })}
              onPayAgain={(placeId) =>
                navigateTo(router, href("payCode", { from: placeId }), { replace: true })
              }
              placeFor={(id) => places?.find((p) => p.place_id === id) ?? null}
              registerBack={registerBack}
              registerClose={registerClose}
            />
        </div>
      </div>
    </PayHeadContext.Provider>
  );
}
