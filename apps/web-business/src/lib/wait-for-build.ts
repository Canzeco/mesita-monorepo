// A new place is `building` until its first build ends, about two minutes
// (MESITA-6926): the add screens wait on it, asking the same door again.

/** How often the wait asks again. */
export const BUILD_POLL_MS = 3000;
/** How long it waits before saying the place will appear shortly. */
export const BUILD_WAIT_MS = 5 * 60_000;

/** Asks `stillBuilding` every BUILD_POLL_MS until it answers false ("built"),
 *  BUILD_WAIT_MS passes ("slow") or `alive` turns false ("stopped"). A failed
 *  ask (null) counts as still building. */
export async function waitForBuild(
  stillBuilding: () => Promise<boolean | null>,
  alive: () => boolean = () => true,
): Promise<"built" | "slow" | "stopped"> {
  const started = Date.now();
  for (;;) {
    await new Promise((done) => setTimeout(done, BUILD_POLL_MS));
    if (!alive()) return "stopped";
    const building = await stillBuilding();
    if (!alive()) return "stopped";
    if (building === false) return "built";
    if (Date.now() - started >= BUILD_WAIT_MS) return "slow";
  }
}
