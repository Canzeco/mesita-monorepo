import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

/** How often an open ticket screen reads the clock again. */
const NOW_TICK_MS = 60_000;

/** THE CLOCK RESERVATIONS ARE JUDGED BY (MESITA-5994): read when the screen gains
 *  focus, when the app comes back to the front, and every minute while it is
 *  open, so a table that passed while the tab sat open moves to
 *  Earlier and loses its Cancel without a restart. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  const tick = useCallback(() => setNow(Date.now()), []);
  useFocusEffect(tick);
  useEffect(() => {
    const id = setInterval(tick, NOW_TICK_MS);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(id);
      app.remove();
    };
  }, [tick]);
  return now;
}
