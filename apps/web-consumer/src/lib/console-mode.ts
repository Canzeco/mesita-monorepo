// THE DESKTOP CONSOLE'S MODE (MESITA-3575). Pato: three modes, because the
// big terminal is hard on the eyes — "phone" (the phone alone), "functions"
// (the phone and the call log), "terminal" (the phone, the call log and the
// request/response panel). Remembered per browser; a blocked localStorage
// just means the default every load.
//
// The default is Phone (MESITA-3826): the console is secondary, opt-in. The
// server renders Phone too, so a loading page paints the card centered,
// never parked at the left edge waiting for localStorage.
//
// Pato, 2026-11-27 (MESITA-5048): Functions and Terminal are back. Phone
// stays the default until this browser chooses otherwise. A browser that
// last left Functions or Terminal open shows that mode again.
export const CONSOLE_VISIBLE = true;

// WHO SEES THE CONSOLE AT ALL (MESITA-6043). The route badge and the call
// log print the address — a gift link's token included — and every Edge
// Function call, so a guest on production never sees them. A non-production
// build shows them to every browser. On production an operator turns them on
// for one browser by opening any page with `?console=on` (remembered in
// localStorage) and off again with `?console=off`. Until a browser is on, the
// mode reads Phone, so the card stays centered with no gutter.
const BUILD_SHOWS_CONSOLE = process.env.NEXT_PUBLIC_VERCEL_ENV !== "production";
const OPT_IN_KEY = "mesita:console";

let enabled: boolean | null = null;

export function readConsoleEnabled(): boolean {
  if (!CONSOLE_VISIBLE) return false;
  if (enabled !== null) return enabled;
  if (BUILD_SHOWS_CONSOLE) {
    enabled = true;
    return enabled;
  }
  const asked = new URLSearchParams(window.location.search).get("console");
  let optedIn = asked === "on";
  try {
    if (asked === "on") window.localStorage.setItem(OPT_IN_KEY, "on");
    if (asked === "off") window.localStorage.removeItem(OPT_IN_KEY);
    optedIn = window.localStorage.getItem(OPT_IN_KEY) === "on";
  } catch {
    // Blocked storage: `?console=on` still turns it on for this load.
  }
  enabled = optedIn;
  return enabled;
}

export function readConsoleEnabledOnServer(): boolean {
  return false;
}

export type ConsoleMode = "phone" | "functions" | "terminal";

export const CONSOLE_MODES: ConsoleMode[] = ["phone", "functions", "terminal"];

const KEY = "mesita:console-mode";
const DEFAULT: ConsoleMode = "phone";

let mode: ConsoleMode | null = null;
const listeners = new Set<() => void>();

export function readConsoleMode(): ConsoleMode {
  if (!readConsoleEnabled()) return DEFAULT;
  if (mode !== null) return mode;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(KEY);
  } catch {
    stored = null;
  }
  mode = CONSOLE_MODES.includes(stored as ConsoleMode)
    ? (stored as ConsoleMode)
    : DEFAULT;
  return mode;
}

export function readConsoleModeOnServer(): ConsoleMode {
  return DEFAULT;
}

export function setConsoleMode(next: ConsoleMode): void {
  if (!readConsoleEnabled()) return;
  mode = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // Private window or blocked storage: the switch still works this load.
  }
  for (const listener of listeners) listener();
}

export function subscribeConsoleMode(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}
