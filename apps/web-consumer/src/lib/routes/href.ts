// Every link to a consumer screen is built here, from ROUTE_MAP (./map.ts).
// `href(id)` for a row with no params, `href(id, params)` for one with
// `:params` (a missing or extra name is a type error), and an optional query
// whose null, undefined and "" values are dropped.

import { ROUTE_MAP, type RouteId } from "./map";

type Pattern<Id extends RouteId> = (typeof ROUTE_MAP)[Id]["pattern"];

type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

export type RouteParams<Id extends RouteId> = {
  [K in ParamNames<Pattern<Id>>]: string;
};

export type RouteQuery = Record<string, string | number | null | undefined>;

type HrefArgs<Id extends RouteId> = [ParamNames<Pattern<Id>>] extends [never]
  ? [query?: RouteQuery]
  : [params: RouteParams<Id>, query?: RouteQuery];

export function href<Id extends RouteId>(id: Id, ...args: HrefArgs<Id>): string {
  const pattern: string = ROUTE_MAP[id].pattern;
  const hasParams = pattern.includes("/:");
  const params = (hasParams ? args[0] : undefined) as Record<string, string> | undefined;
  const query = (hasParams ? args[1] : args[0]) as RouteQuery | undefined;
  const path = pattern.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params?.[name];
    if (value === undefined) throw new Error(`href("${id}"): missing param ${name}`);
    return encodeURIComponent(value);
  });
  if (!query) return path;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  }
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

/** One credit movement's page: the entry is its kind and the ledger row's
 *  own id (MESITA-6106), so two same-kind entries never share an address. An
 *  answer from before the id rides without one: kind and millisecond. */
export function creditEntryHref(placeId: string, e: { kind: string; at: string; id?: string | null }): string {
  return href("credit", { placeId, entry: `${e.kind}.${e.id ?? Date.parse(e.at)}` });
}
