// THE BROWSER'S STORAGE (MESITA-8138): storage.ts's twin for the web build,
// app.mesita.ai. A browser has no Keychain, so both stores are the page's own
// localStorage, which the browser already keeps to this one address; sealing
// it with a key kept in the same place would protect nothing.

// The phone's types hold no browser globals (tsconfig lib), so this file names
// the one it uses.
declare const window: { localStorage: { getItem(name: string): string | null; setItem(name: string, value: string): void; removeItem(name: string): void } };

function read(name: string): string | null {
  try {
    return window.localStorage.getItem(name);
  } catch {
    // Storage switched off (a private window in some browsers): nothing is kept.
    return null;
  }
}

function write(name: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, value);
  } catch {
    // Full or switched off: the value lives for this page only.
  }
}

const store = {
  get: (name: string): Promise<string | null> => Promise.resolve(read(name)),
  set: (name: string, value: string): Promise<void> => Promise.resolve(write(name, value)),
  remove: (name: string): Promise<void> => Promise.resolve(write(name, null)),
};

export const plain = store;
export const secret = store;
