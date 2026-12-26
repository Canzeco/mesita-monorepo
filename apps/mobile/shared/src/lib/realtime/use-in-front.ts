import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** True while the app is in front. "inactive" (a pulled-down notification
 *  shade, the app switcher) is still in front: only the background closes. */
export function useInFront(): boolean {
  const [front, setFront] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setFront(state !== "background"));
    return () => sub.remove();
  }, []);
  return front;
}
