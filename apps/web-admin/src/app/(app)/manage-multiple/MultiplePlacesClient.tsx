"use client";

// Multiple Places, three blocks (MESITA-7378, Pato, 2026-12-18: "one searchbar
// to search places from Google, one to select all places from Mesita, and
// Actions, which receives IDs as input"):
//   1. Google Search: one search per line. What it finds lands in Actions.
//   2. Mesita Search: one button, every place on Mesita into Actions.
//   3. Actions: a box of Google Place IDs, the places behind them, and the
//      writes those places take.
// The IDs box is the one source of truth: there is no list to filter or pick
// from. What a run costs is on Settings › Places › Creation and Updation.

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play, Search, Store } from "lucide-react";
import { Button, EmptyState, FileField, Notice, SectionCard, Spinner, TextAreaField } from "@/components/admin-ui";
import { readBulkSearch } from "@/lib/bulk-search-response";
import type { PlaceLite, SearchResponse } from "@/lib/places-types";
import { searchPlacesByGoogleIds, type PlaceHit } from "./actions";
import { ActionBar } from "./ActionBar";
import type { BatchRow } from "./batch-throw";
import { GoogleForm, type GoogleQuery } from "./GoogleForm";
import { badPlaceIdEntries, MAX_GOOGLE_PLACE_IDS, parseGooglePlaceIds } from "./google-place-ids";
import { googleRow, listCsv, pastedRow, placeWord, type ListRow } from "./list-rows";
import { pageOf } from "./mesita-search-page";
import { planRun, type CrenupAction } from "./pipeline";
import { PlacesTable } from "./PlacesTable";
import { placesWord, runPlaces, runSummary } from "./run-places";
import { useCatalog } from "./use-catalog";

const NONE: ReadonlySet<string> = new Set();
const TYPING_WAIT_MS = 400;
/** Bad entries the notice names before it counts the rest. */
const BAD_SHOWN = 5;

/** The Mesita places behind these Google IDs, 250 a call. */
async function readHits(ids: string[]): Promise<{ hits: PlaceHit[]; error: string | null }> {
  const hits: PlaceHit[] = [];
  try {
    for (let i = 0; i < ids.length; i += MAX_GOOGLE_PLACE_IDS) {
      const r = await searchPlacesByGoogleIds(ids.slice(i, i + MAX_GOOGLE_PLACE_IDS));
      if (!r.ok) return { hits, error: r.error };
      hits.push(...r.data);
    }
  } catch (err) {
    return { hits, error: err instanceof Error ? err.message : String(err) };
  }
  return { hits, error: null };
}

function saveCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** The IDs already in the box, then the new ones, each once. */
function withIds(text: string, add: string[]): string {
  return [...new Set([...parseGooglePlaceIds(text, Infinity), ...add])].join("\n");
}

export function MultiplePlacesClient() {
  const catalog = useCatalog();

  const [google, setGoogle] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  /** The Actions box, as typed. */
  const [text, setText] = useState("");
  /** The IDs whose places have been looked up: only these make rows. */
  const [ids, setIds] = useState<string[]>([]);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const ask = useRef(0);

  /** Places read since the catalogue loaded: lookups and a run's places. */
  const [fresh, setFresh] = useState<ReadonlyMap<string, PlaceHit>>(new Map());
  const [page, setPage] = useState(1);
  const [running, setRunning] = useState<CrenupAction | null>(null);
  const [results, setResults] = useState<Record<string, BatchRow>>({});
  const [summary, setSummary] = useState<string | null>(null);
  /** The last action and every place it took since the box changed, so the
   *  next run of 250 moves on instead of taking the same ones. */
  const [ran, setRan] = useState<{ action: CrenupAction; keys: ReadonlySet<string> } | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const known = useMemo(() => {
    const m = new Map<string, PlaceHit>();
    for (const p of catalog.places) if (p.google_place_id) m.set(p.google_place_id, p);
    for (const [id, p] of fresh) m.set(id, p);
    return m;
  }, [catalog.places, fresh]);

  const found = useMemo(() => {
    const m = new Map<string, PlaceLite>();
    for (const p of google?.uniquePlaces ?? []) m.set(p.id, p);
    return m;
  }, [google]);

  const rows: ListRow[] = useMemo(
    () =>
      ids.map((id) => {
        const p = found.get(id);
        return p ? googleRow(p, known.get(id) ?? null) : pastedRow(id, known.get(id) ?? null);
      }),
    [ids, found, known],
  );
  const view = pageOf(rows, page);
  const bad = useMemo(() => badPlaceIdEntries(text), [text]);

  // One run takes 250 at most: the first 250 this action has not taken yet.
  const ranBy = (action: CrenupAction) => (ran?.action === action ? ran.keys : NONE);
  const plan = (action: CrenupAction) => planRun(action, rows, placeWord, ranBy(action), MAX_GOOGLE_PLACE_IDS);
  const left = ran ? rows.filter((r) => !ran.keys.has(r.key)).length : 0;

  const mesitaIds = useMemo(
    () => catalog.places.map((p) => p.google_place_id).filter((id): id is string => Boolean(id)),
    [catalog.places],
  );
  const noId = catalog.places.length - mesitaIds.length;
  const capped = !catalog.loading && catalog.total !== null && catalog.places.length < catalog.total;
  const busy = running !== null;

  function keep(hits: PlaceHit[]) {
    setFresh((m) => {
      const next = new Map(m);
      for (const h of hits) if (h.google_place_id) next.set(h.google_place_id, h);
      return next;
    });
  }

  /** The box changed: nothing reported about the old IDs holds. `sure` are
   *  IDs whose places are already read, so they need no lookup. */
  function change(next: string, sure: ReadonlySet<string> = NONE) {
    setText(next);
    setPage(1);
    setResults({});
    setSummary(null);
    setRan(null);
    setCopyNote(null);
    setLookError(null);
    if (timer.current !== null) window.clearTimeout(timer.current);
    const turn = ++ask.current;
    const all = parseGooglePlaceIds(next, Infinity);
    const unread = all.filter((id) => !sure.has(id) && !known.has(id));
    if (unread.length === 0) {
      setIds(all);
      setLooking(false);
      return;
    }
    // Nothing shows until the read says which of these Mesita holds: a place
    // read as "not on Mesita" too early would offer Create.
    setIds([]);
    setLooking(true);
    timer.current = window.setTimeout(async () => {
      const r = await readHits(unread);
      if (turn !== ask.current) return;
      keep(r.hits);
      if (r.error) setLookError(`Couldn't look these places up: ${r.error}`);
      else setIds(all);
      setLooking(false);
    }, TYPING_WAIT_MS);
  }

  async function search(q: GoogleQuery) {
    setSearching(true);
    setGoogle(null);
    setSearchError(null);
    let error: string | null = null;
    try {
      const data = await readBulkSearch(
        await fetch("/api/bulk-search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(q),
        }),
      );
      if (data.ok) {
        const held = await readHits(data.uniquePlaces.filter((p) => p.existsInMesita).map((p) => p.id));
        keep(held.hits);
        setGoogle(data);
        if (held.error) error = `Couldn't read the states of the places on Mesita: ${held.error}`;
        // Google's own answer says which of these Mesita holds, and those
        // were just read: none needs a second lookup.
        const got = data.uniquePlaces.map((p) => p.id);
        if (!held.error && got.length > 0) change(withIds(text, got), new Set(got));
      } else error = data.error || "Search failed";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    setSearchError(error);
    setSearching(false);
  }

  async function run(action: CrenupAction) {
    if (busy) return;
    const { targets, refused } = plan(action);
    const runIds = targets.map((r) => r.googleId).filter((id): id is string => Boolean(id));
    const no: Record<string, BatchRow> = Object.fromEntries(
      refused.map(({ row, why }) => [row.key, { state: "error" as const, name: row.name, error: why }]),
    );
    setCopyNote(null);
    // No place can take it: nothing is sent, and every place says why.
    if (runIds.length === 0) {
      setResults((old) => ({ ...old, ...no }));
      setSummary(runSummary(action, no));
      return;
    }
    setRunning(action);
    setSummary(null);
    setResults((old) => ({ ...old, ...no, ...Object.fromEntries(runIds.map((id) => [id, { state: "running" as const }])) }));
    const done = await runPlaces(action, runIds);
    // The states moved: read these places again before the bar unlocks.
    const after = await readHits(runIds);
    keep(after.hits);
    setResults((old) => ({ ...old, ...done }));
    setSummary(runSummary(action, { ...no, ...done }) + (after.error ? " · states not refreshed" : ""));
    setRan({ action, keys: new Set([...ranBy(action), ...runIds, ...Object.keys(no)]) });
    setRunning(null);
  }

  async function copy(list: string[], what: string) {
    try {
      await navigator.clipboard.writeText(list.join("\n"));
      setCopyNote(`${what} copied`);
    } catch {
      setCopyNote("Could not copy: the browser refused the clipboard");
    }
  }

  // Only FAILED places: one that reads unknown may have run, so re-sending it
  // could repeat a paid write.
  const failedIds = Object.keys(results).filter((id) => results[id].state === "error");
  const failedQueries = google?.queries.filter((q) => q.error !== null) ?? [];
  const emptyQueries = google?.queries.filter((q) => q.error === null && q.places.length === 0) ?? [];

  return (
    <>
      <SectionCard icon={<Search />} title="Google Search" subtitle="One search per line. What Google finds goes into Actions.">
        <div className="mt-ds-lg flex flex-col gap-ds-lg">
          <GoogleForm busy={busy || searching} searching={searching} onSearch={(q) => void search(q)} />
          {searchError ? <Notice>{searchError}</Notice> : null}
          {failedQueries.length > 0 ? (
            <Notice>
              {failedQueries.map((q) => (
                <p key={q.query}>
                  {q.query}: {q.error}
                </p>
              ))}
            </Notice>
          ) : null}
          {google?.mesitaLookupError ? (
            <Notice tone="warning">
              Couldn&apos;t check which places are already on Mesita: {google.mesitaLookupError}. Create skips the ones that are.
            </Notice>
          ) : null}
          {google ? (
            <p className="text-ds-muted text-ds-caption-1" role="status">
              {[
                `${placesWord(google.uniquePlaces.length)} found`,
                google.filteredOutCount > 0 ? `${google.filteredOutCount} not a Mesita type of place` : null,
                emptyQueries.length > 0 ? `nothing for ${emptyQueries.map((q) => q.query).join(", ")}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard icon={<Store />} title="Mesita Search" subtitle="Every place on Mesita, into Actions.">
        <div className="mt-ds-lg flex flex-wrap items-center gap-ds-md">
          <Button
            tone="secondary"
            pending={catalog.loading}
            disabled={busy || catalog.loading || mesitaIds.length === 0}
            onClick={() => change(withIds(text, mesitaIds))}
          >
            {catalog.loading ? "Loading places…" : `Select all ${mesitaIds.length}`}
          </Button>
          <span className="text-ds-muted text-ds-caption-1">
            {[
              noId > 0 ? `${noId} without a Google ID cannot be selected` : null,
              capped ? `${catalog.total} on Mesita, not all loaded` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        {catalog.error ? (
          <Notice tone="warning" className="mt-ds-lg">
            <div className="flex flex-wrap items-center gap-ds-md">
              <p className="min-w-0 flex-1">
                Loaded {catalog.places.length}, then stopped: {catalog.error}
              </p>
              <Button tone="secondary" size="sm" onClick={catalog.retry}>
                Retry
              </Button>
            </div>
          </Notice>
        ) : null}
      </SectionCard>

      <SectionCard icon={<Play />} title="Actions" subtitle="The places to act on, by Google Place ID. The two searches fill this box; you can also paste or upload IDs.">
        <div className="mt-ds-lg flex flex-col gap-ds-lg">
          <TextAreaField
            label="Google Place IDs"
            placeholder="One per line"
            value={text}
            onChange={(v) => change(v)}
            disabled={busy}
            spellCheck={false}
            rows={4}
          />
          <FileField
            label="Upload CSV or TXT"
            accept=".csv,.txt,text/csv,text/plain"
            disabled={busy}
            onText={(more) => change(text ? `${text}\n${more}` : more)}
          />
          {lookError ? <Notice>{lookError}</Notice> : null}
          {bad.length > 0 ? (
            <Notice tone="warning">
              Not a Google Place ID, left out: {bad.slice(0, BAD_SHOWN).join(", ")}
              {bad.length > BAD_SHOWN ? ` and ${bad.length - BAD_SHOWN} more` : ""}.
              {ids.length > 0 ? ` The other ${ids.length} still run.` : ""}
            </Notice>
          ) : null}
        </div>

        <div className="border-ds-separator -mx-ds-2xl mt-ds-lg border-t">
          {rows.length > 0 ? (
            <PlacesTable rows={view.rows} results={results} />
          ) : looking ? (
            <div className="px-ds-2xl pt-ds-lg">
              <Spinner label="Looking these places up" />
            </div>
          ) : (
            <EmptyState className="m-ds-2xl mb-ds-sm">No places yet. Search, select all, or paste IDs.</EmptyState>
          )}
        </div>

        {rows.length > 0 ? (
          <div className="border-ds-separator bg-ds-paper sticky bottom-0 z-10 -mx-ds-2xl -mb-ds-2xl flex flex-wrap items-center gap-ds-md rounded-b-ds-xl border-t px-ds-2xl py-ds-md">
            <ActionBar count={rows.length} plan={plan} running={running} onRun={(action) => void run(action)} onClear={() => change("")} />
            <span className="flex w-full flex-wrap items-center gap-ds-sm text-ds-caption-1">
              <span className="text-ds-muted tabular-nums" aria-live="polite">
                {summary
                  ? summary + (left > 0 ? ` · ${left} left for the next run` : "")
                  : rows.length > MAX_GOOGLE_PLACE_IDS
                    ? `${rows.length} places, ${MAX_GOOGLE_PLACE_IDS} a run`
                    : view.pages > 1
                      ? `${view.from} to ${view.to} of ${view.total}`
                      : ""}
              </span>
              {view.pages > 1 ? (
                <span className="flex gap-ds-sm">
                  <Button tone="secondary" size="icon" aria-label="Previous page" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}>
                    <ChevronLeft aria-hidden className="h-4 w-4" />
                  </Button>
                  <Button tone="secondary" size="icon" aria-label="Next page" disabled={view.page >= view.pages} onClick={() => setPage(view.page + 1)}>
                    <ChevronRight aria-hidden className="h-4 w-4" />
                  </Button>
                </span>
              ) : null}
              <span className="flex flex-wrap items-center gap-ds-xs sm:ml-auto">
                {copyNote ? (
                  <span className="text-ds-muted" role="status">
                    {copyNote}
                  </span>
                ) : null}
                {failedIds.length > 0 ? (
                  <Button tone="ghost" size="sm" onClick={() => void copy(failedIds, "Failed IDs")}>
                    Copy failed IDs
                  </Button>
                ) : null}
                <Button tone="ghost" size="sm" onClick={() => saveCsv("places", listCsv(rows))}>
                  Download CSV
                </Button>
              </span>
            </span>
          </div>
        ) : null}
      </SectionCard>
    </>
  );
}
