import type { SearchErrorResponse, SearchResponse } from "@/lib/places-types";

/** Reads `/api/bulk-search`'s answer. A refused call (the proxy's 401 for an
 *  ended session, a 5xx page from the platform) is checked on `res.ok` before
 *  any parse, so it reads as an error line and never as a JSON parse error
 *  (MESITA-6021). The route's own `{ ok: false, error }` body still wins. */
export async function readBulkSearch(
  res: Response,
): Promise<SearchResponse | SearchErrorResponse> {
  if (res.ok) return (await res.json()) as SearchResponse | SearchErrorResponse;
  let error: string | null = null;
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error) error = body.error;
  } catch {
    // Not JSON: an HTML page or an empty body.
  }
  if (!error && res.status === 401) error = "Your session has ended. Sign in again.";
  return { ok: false, error: `${error ?? "Request failed"} (HTTP ${res.status})` };
}
