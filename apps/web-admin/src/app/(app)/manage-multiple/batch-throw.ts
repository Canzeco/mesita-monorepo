import type { CrenupAction } from "./pipeline";
import type { BatchRowState } from "./StateIcon";

// What a write box's rows say when its batch THREW (MESITA-6001). A throw
// means the answer was lost, not that nothing ran: the server action may have
// written some or all of the places before the browser lost it. So no row is
// marked failed on the throw alone. The box looks the places up again
// (resolveMesitaIds) and each row says what that read shows:
//   - landed      → done, "checked after the error";
//   - not landed  → failed, safe to retry (Copy failed IDs takes it);
//   - can't tell  → unknown: check the place before retrying. Copy failed
//     IDs leaves these out, so a paid run is never re-sent blind.

export type BatchRow = {
  state: BatchRowState;
  name?: string;
  detail?: string;
  error?: string;
  placeId?: string;
  alreadyExisted?: boolean;
};

/** One place as the re-check reads it. */
export type Recheck = {
  placeId: string;
  name: string;
  listed: boolean;
  /** places.state: 'archived' once Delete landed. */
  state: string | null;
  /** A Deep Enrich run holds it (content_state generating). */
  enriching: boolean;
};

export type RecheckResult =
  | { ok: true; found: Map<string, Recheck> }
  | { ok: false; error: string };

const CHECKED = "checked after the error";

function unknownRow(error: string, name?: string): BatchRow {
  return {
    state: "unknown",
    ...(name ? { name } : {}),
    error: `${error}. The answer was lost, so this may have run: check the place before retrying.`,
  };
}

function retryRow(error: string, what: string, name?: string): BatchRow {
  return {
    state: "error",
    ...(name ? { name } : {}),
    error: `${error}. ${what}: safe to retry.`,
  };
}

/** The row each Google Place ID shows after a thrown batch, given the
 *  re-check (null while it has not run). */
export function rowsAfterThrow(
  action: CrenupAction,
  googleIds: readonly string[],
  error: string,
  recheck: RecheckResult | null,
): Record<string, BatchRow> {
  if (!recheck || !recheck.ok) {
    const why = recheck && !recheck.ok ? `${error}; the re-check failed too (${recheck.error})` : error;
    return Object.fromEntries(googleIds.map((id) => [id, unknownRow(why)]));
  }
  return Object.fromEntries(
    googleIds.map((id): [string, BatchRow] => [id, rowAfterThrow(action, error, recheck.found.get(id))]),
  );
}

function rowAfterThrow(action: CrenupAction, error: string, found: Recheck | undefined): BatchRow {
  if (action === "create") {
    if (!found) return retryRow(error, "Not on Mesita: the create did not land");
    return {
      state: "existed",
      name: found.name,
      placeId: found.placeId,
      detail: `On Mesita (${CHECKED})`,
    };
  }
  if (!found) return { state: "error", error: "Not on Mesita" };
  const name = found.name;
  if (action === "list") {
    return found.listed
      ? { state: "ok", name, detail: `Enabled (${CHECKED})` }
      : retryRow(error, "Still disabled", name);
  }
  if (action === "unlist") {
    return !found.listed
      ? { state: "ok", name, detail: `Disabled (${CHECKED})` }
      : retryRow(error, "Still enabled", name);
  }
  if (action === "delete") {
    return found.state === "archived"
      ? { state: "ok", name, detail: `Archived (${CHECKED})` }
      : retryRow(error, "Not archived", name);
  }
  if (action === "enrich" && found.enriching) {
    return { state: "enriching", name, detail: `Deep Enrich running (${CHECKED})` };
  }
  // Fast Update, Deep Update and an Enrich not yet visible leave nothing the
  // re-check can read apart from "did not run".
  return unknownRow(error, name);
}
