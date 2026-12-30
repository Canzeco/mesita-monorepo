import type { ProviderReturn } from "./provider-page";

// A PROVIDER'S SIGN-IN IN A BROWSER (MESITA-8141). The page itself goes to
// Google and comes back: a phone's browser blocks a window opened after a
// wait. The app starts again on the way back, so the answer is read here
// before the router reads the address, which is no screen of the app.

declare const window: {
  location: { href: string; pathname: string; search: string; assign(url: string): void };
  history: { replaceState(state: null, title: string, url: string): void };
  sessionStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
  addEventListener(event: "pageshow", then: (event: { persisted: boolean }) => void, options: { once: boolean }): void;
};

const TARGET = "mesita.signin.target";

let answer: ProviderReturn | null = null;
if (window.location.pathname === "/auth/callback") {
  answer = { url: window.location.href, target: window.sessionStorage.getItem(TARGET) };
  window.sessionStorage.removeItem(TARGET);
  window.history.replaceState(null, "", "/");
}
const opened = window.location.pathname + window.location.search;

/** The address the app was opened at, before a guard moved it to sign-in. */
export const openedAt = (): string | null => (opened === "/" ? null : opened);

/** Leaves for the provider. It answers only if the guest comes back with the
 *  browser's Back to this same page: they closed it. */
export function askProvider(url: string, _back: string, target: string | null): Promise<ProviderReturn | null> {
  if (target) window.sessionStorage.setItem(TARGET, target);
  return new Promise((resolve) => {
    window.addEventListener("pageshow", () => resolve(null), { once: true });
    window.location.assign(url);
  });
}

/** The answer this start came back with, once. */
export function providerReturn(): ProviderReturn | null {
  const given = answer;
  answer = null;
  return given;
}
