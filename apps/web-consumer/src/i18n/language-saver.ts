// SETTINGS › LANGUAGE, ONE SAVE AT A TIME (MESITA-5899). Taps switch the app
// at once (the cached profile row), and the saves behind them run one after
// the other, the newest tap only: a tap made while a save is in flight waits
// for it and is then saved by itself, and the taps in between are never sent.
// So the screen never steps back through an older tap (A-B-A-B) when an
// earlier save answers, and a refused save puts back what the server holds,
// never a tap it never saved.
//
// Pure of React and the network: GuestLanguageProvider passes the cache and
// the save; the test drives it with promises it resolves by hand.

/** A language code as consumers.locale holds it; null = Device language. */
export type SavedLocale = string | null;

export type LanguageSaverDeps = {
  /** The cached profile row's locale; undefined when no row is cached. */
  read: () => SavedLocale | undefined;
  /** Writes the cached row's locale (the screen switches on it). */
  write: (locale: SavedLocale) => void;
  /** Saves on the server; resolves with what the server now holds. */
  save: (locale: SavedLocale) => Promise<SavedLocale>;
  /** The last tap's save was refused; the server's choice is back. */
  onRefused: () => void;
};

export type LanguageSaver = {
  choose: (next: SavedLocale) => void;
  /** Resolves when no save is in flight (tests). */
  idle: () => Promise<void>;
};

export function createLanguageSaver(deps: LanguageSaverDeps): LanguageSaver {
  // What the server holds, known while a run is going; the tap to save next.
  let held: SavedLocale = null;
  let wanted: SavedLocale = null;
  let running: Promise<void> | null = null;

  async function run(): Promise<void> {
    while (wanted !== held) {
      const target = wanted;
      try {
        held = await deps.save(target);
      } catch {
        if (wanted === target) {
          // The newest tap failed: the server still holds `held`.
          wanted = held;
          deps.write(held);
          deps.onRefused();
          return;
        }
        // A newer tap waits: the loop saves it next.
        continue;
      }
      // The save's answer may have written its own row into the cache; a
      // newer tap stays on screen.
      if (wanted !== target) deps.write(wanted);
    }
  }

  return {
    choose(next) {
      const now = deps.read();
      if (now === undefined) return;
      // A fresh run starts from the cached row, which is the server's choice
      // whenever no save is in flight.
      if (!running) held = now;
      wanted = next;
      deps.write(next);
      if (running) return;
      running = run().finally(() => {
        running = null;
      });
    },
    idle: () => running ?? Promise.resolve(),
  };
}
