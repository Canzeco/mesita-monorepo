// One model of Next's redirect matching, shared by the route tests: the hop
// and cycle test, the shadow test and the destination test all ask it, so a
// `has` row or a `:param(regex)` source means the same thing in each.
//
// What it models: rows fire in table order, first match wins; `:name` is one
// segment, `:name(regex)` one segment matching the group, `:name*` zero or
// more; a `has` query matches when the key is present and its value matches
// the row's value as an anchored regex (named groups feed the destination);
// the source query is merged into the destination's.

export type Row = {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: Array<{ type: string; key?: string; value?: string }>;
};

/** A Mesita row id, used as the sample value for any regex param or query. */
export const SAMPLE_ID = "00000000-0000-4000-8000-000000000000";

function sourceRegex(source: string): RegExp {
  const re = source
    .split("/")
    .slice(1)
    .map((seg) => {
      let m = /^:([A-Za-z]+)\*$/.exec(seg);
      if (m) return `(?<${m[1]}>(?:/[^/]+)*)`;
      m = /^:([A-Za-z]+)\((.+)\)$/.exec(seg);
      if (m) return `/(?<${m[1]}>${m[2]})`;
      m = /^:([A-Za-z]+)$/.exec(seg);
      if (m) return `/(?<${m[1]}>[^/]+)`;
      return `/${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
    })
    .join("");
  return new RegExp(`^${re || "/"}$`);
}

/** The captures if `row` fires for this address, else null. */
export function fire(row: Row, address: string): Record<string, string> | null {
  const [path = "", query = ""] = address.split("?");
  const m = sourceRegex(row.source).exec(path);
  if (!m) return null;
  const caps: Record<string, string> = { ...(m.groups ?? {}) };
  const held = new URLSearchParams(query);
  for (const h of row.has ?? []) {
    if (h.type !== "query" || !h.key) return null;
    const v = held.get(h.key);
    if (v === null) return null;
    if (h.value === undefined) continue;
    const hm = new RegExp(`^(?:${h.value})$`).exec(v);
    if (!hm) return null;
    Object.assign(caps, hm.groups ?? {});
  }
  return caps;
}

/** The row Next would fire for `address`: the first match. */
export function firstRedirect(table: Row[], address: string): Row | undefined {
  return table.find((r) => fire(r, address) !== null);
}

/** Where one hop lands: the destination with captures filled and the source
 *  query merged in. */
export function hop(row: Row, address: string): string {
  const caps = fire(row, address) ?? {};
  const [destPath = "", destQuery = ""] = row.destination.split("?");
  const filled = destPath.replace(/:([A-Za-z]+)\*?/g, (_, n: string) => {
    const v = caps[n] ?? "";
    return v.startsWith("/") ? v.slice(1) : v;
  });
  const q = new URLSearchParams(destQuery.replace(/:([A-Za-z]+)/g, (_, n: string) => caps[n] ?? ""));
  for (const [k, v] of new URLSearchParams(address.split("?")[1] ?? "")) {
    if (!q.has(k)) q.append(k, v);
  }
  const path = filled.replace(/\/+$/, "") || "/";
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

/** The addresses visited from `address`, stopping at the first one no row
 *  fires on (or after `max` hops). */
export function chain(table: Row[], address: string, max = 5): string[] {
  const seen = [address];
  let cur = address;
  for (let i = 0; i < max; i += 1) {
    const row = firstRedirect(table, cur);
    if (!row) break;
    cur = hop(row, cur);
    seen.push(cur);
    if (seen.indexOf(cur) !== seen.length - 1) break;
  }
  return seen;
}

/** A concrete address that fires `row`: params and regex query values take
 *  SAMPLE_ID (or "sample" for a plain param), literal query values themselves. */
export function sampleFor(row: Row): string {
  const path = row.source
    .replace(/:[A-Za-z]+\*/g, "")
    .replace(/:[A-Za-z]+\([^)]*\)/g, SAMPLE_ID)
    .replace(/:[A-Za-z]+/g, "sample")
    .replace(/\/+$/, "") || "/";
  const q = new URLSearchParams();
  for (const h of row.has ?? []) {
    if (!h.key) continue;
    const literal = h.value !== undefined && !/[()[\]\\|?*+{}^$.]/.test(h.value);
    q.set(h.key, literal ? h.value! : SAMPLE_ID);
  }
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}
