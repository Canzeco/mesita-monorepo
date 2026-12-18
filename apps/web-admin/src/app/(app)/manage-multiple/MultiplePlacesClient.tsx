"use client";

// Multiple Places (MESITA-7363): one card. On Mesita, On Google and Paste IDs
// fill the same list; pick places; one bar holds the writes those places take.
// What a run costs is on Settings › Places › Creation and Updation.

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Button,
  ChoicePill,
  EmptyState,
  FileField,
  Notice,
  SearchField,
  SelectField,
  Spinner,
  TextAreaField,
} from "@/components/admin-ui";
import { CARD_CLASS } from "@/components/admin-ui/classes";
import { readBulkSearch } from "@/lib/bulk-search-response";
import type { SearchResponse } from "@/lib/places-types";
import { searchPlacesByGoogleIds, type PlaceHit } from "./actions";
import { ActionBar } from "./ActionBar";
import type { BatchRow } from "./batch-throw";
import { GoogleForm, type GoogleQuery } from "./GoogleForm";
import { MAX_GOOGLE_PLACE_IDS, parseGooglePlaceIds } from "./google-place-ids";
import {
  filterGroups,
  googleCsv,
  googleRow,
  listCsv,
  mesitaRow,
  pastedRow,
  rowMatches,
  type ListRow,
} from "./list-rows";
import { pageOf } from "./mesita-search-page";
import type { CrenupAction } from "./pipeline";
import { PlacesTable } from "./PlacesTable";
import { placesWord, runPlaces, runSummary } from "./run-places";
import { useCatalog } from "./use-catalog";

export type Source = "mesita" | "google" | "paste";

const SOURCES: { key: Source; label: string }[] = [
  { key: "mesita", label: "On Mesita" },
  { key: "google", label: "On Google" },
  { key: "paste", label: "Paste IDs" },
];

const NONE: ReadonlySet<string> = new Set();
const PASTE_WAIT_MS = 400;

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

export function MultiplePlacesClient({ initialSource }: { initialSource: Source }) {
  const catalog = useCatalog();
  const [source, setSource] = useState<Source>(initialSource);
  const [words, setWords] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);

  const [google, setGoogle] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [pasted, setPasted] = useState("");
  const [pastedIds, setPastedIds] = useState<string[]>([]);
  const [looking, setLooking] = useState(false);
  const pasteTimer = useRef<number | null>(null);
  const pasteAsk = useRef(0);
  /** What went wrong finding places, by source. */
  const [findError, setFindError] = useState<Partial<Record<Source, string>>>({});

  /** Places read since the catalogue loaded: search matches and a run's
   *  places, whose states moved. */
  const [fresh, setFresh] = useState<ReadonlyMap<string, PlaceHit>>(new Map());

  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE);
  const [running, setRunning] = useState<CrenupAction | null>(null);
  const [results, setResults] = useState<Record<string, BatchRow>>({});
  const [summary, setSummary] = useState<string | null>(null);
  /** Every place a run took since the list last changed, so the next pick of
   *  250 moves on instead of taking the same ones. */
  const [ran, setRan] = useState<ReadonlySet<string>>(NONE);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (pasteTimer.current !== null) window.clearTimeout(pasteTimer.current);
    },
    [],
  );

  const known = useMemo(() => {
    const m = new Map<string, PlaceHit>();
    for (const p of catalog.places) if (p.google_place_id) m.set(p.google_place_id, p);
    for (const [id, p] of fresh) m.set(id, p);
    return m;
  }, [catalog.places, fresh]);

  const rows: ListRow[] = useMemo(() => {
    if (source === "google") return (google?.uniquePlaces ?? []).map((p) => googleRow(p, known.get(p.id) ?? null));
    if (source === "paste") return pastedIds.map((id) => pastedRow(id, known.get(id) ?? null));
    const inCatalog = new Set(catalog.places.map((p) => p.id));
    return [
      ...catalog.places.map((p) => mesitaRow((p.google_place_id && known.get(p.google_place_id)) || p)),
      // A place a run just created, or one a search found, once the catalogue is in.
      ...(catalog.loading ? [] : [...fresh.values()].filter((p) => !inCatalog.has(p.id)).map(mesitaRow)),
    ];
  }, [source, google, pastedIds, known, fresh, catalog.places, catalog.loading]);

  const groups = useMemo(() => (source === "mesita" ? filterGroups(rows) : []), [source, rows]);
  // A place the last run wrote stays in view, whatever its new state is.
  const shown = useMemo(
    () => (source === "mesita" ? rows.filter((r) => results[r.key] || rowMatches(r, filter, words)) : rows),
    [source, rows, results, filter, words],
  );
  const view = pageOf(shown, page);
  const pickedRows = useMemo(() => rows.filter((r) => picked.has(r.key)), [rows, picked]);

  const pickable = shown.filter((r) => r.googleId);
  const waiting = pickable.filter((r) => !ran.has(r.key));
  const nextPick = (waiting.length > 0 ? waiting : pickable).slice(0, MAX_GOOGLE_PLACE_IDS);

  const busy = running !== null;
  const loading = source === "mesita" ? catalog.loading : source === "google" ? searching : looking;

  /** The list changed: nothing picked or reported about the old one holds. */
  function newList() {
    setPage(1);
    setPicked(NONE);
    setResults({});
    setSummary(null);
    setRan(NONE);
    setCopyNote(null);
  }

  function keep(hits: PlaceHit[]) {
    setFresh((m) => {
      const next = new Map(m);
      for (const h of hits) if (h.google_place_id) next.set(h.google_place_id, h);
      return next;
    });
  }

  async function search(q: GoogleQuery) {
    newList();
    setSearching(true);
    setGoogle(null);
    setFindError((e) => ({ ...e, google: undefined }));
    let error: string | undefined;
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
      } else error = data.error || "Search failed";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    setFindError((e) => ({ ...e, google: error }));
    setSearching(false);
  }

  function paste(text: string) {
    setPasted(text);
    newList();
    if (pasteTimer.current !== null) window.clearTimeout(pasteTimer.current);
    const ask = ++pasteAsk.current;
    const ids = parseGooglePlaceIds(text, Infinity);
    // Nothing shows until the read says which of these Mesita holds.
    setPastedIds([]);
    setLooking(ids.length > 0);
    setFindError((e) => ({ ...e, paste: undefined }));
    if (ids.length === 0) return;
    pasteTimer.current = window.setTimeout(async () => {
      const r = await readHits(ids);
      if (ask !== pasteAsk.current) return;
      keep(r.hits);
      if (r.error) setFindError((e) => ({ ...e, paste: `Couldn't look these places up: ${r.error}` }));
      else setPastedIds(ids);
      setLooking(false);
    }, PASTE_WAIT_MS);
  }

  async function run(action: CrenupAction, targets: ListRow[]) {
    const ids = targets.map((r) => r.googleId).filter((id): id is string => Boolean(id));
    if (busy || ids.length === 0) return;
    setRunning(action);
    setSummary(null);
    setCopyNote(null);
    setResults(Object.fromEntries(ids.map((id) => [id, { state: "running" as const }])));
    const done = await runPlaces(action, ids);
    // The states moved: read these places again before the bar unlocks.
    const after = await readHits(ids);
    keep(after.hits);
    setResults(done);
    setSummary(
      runSummary(action, done) + (after.error ? " · states not refreshed, press Reload" : ""),
    );
    setRan((s) => new Set([...s, ...ids]));
    setPicked(NONE);
    setRunning(null);
  }

  function togglePage() {
    const keys = view.rows.filter((r) => r.googleId).map((r) => r.key);
    const all = keys.every((k) => picked.has(k));
    setPicked((s) => {
      const next = new Set(s);
      for (const k of keys) {
        if (all) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  async function copy(ids: string[], what: string) {
    try {
      await navigator.clipboard.writeText(ids.join("\n"));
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
  const capped = !catalog.loading && catalog.total !== null && catalog.places.length < catalog.total;

  const emptyText =
    source === "google"
      ? google
        ? "No places found."
        : "Search Google and the places show up here."
      : source === "paste"
        ? pasted.trim()
          ? "No Google Place ID in that text."
          : "Paste IDs and the places show up here."
        : rows.length > 0
          ? "No places match."
          : "No places on Mesita.";

  return (
    <section aria-label="Places" className={CARD_CLASS}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Where to look" className="flex flex-wrap gap-2">
            {SOURCES.map((s) => (
              <ChoicePill
                key={s.key}
                active={source === s.key}
                disabled={busy}
                onClick={() => {
                  if (s.key === source) return;
                  setSource(s.key);
                  newList();
                }}
              >
                {s.label}
              </ChoicePill>
            ))}
          </div>
          {source === "mesita" ? (
            <>
              <SearchField
                aria-label="Find a place"
                placeholder="Name, city, street or category"
                value={words}
                disabled={busy}
                onChange={(v) => {
                  setWords(v);
                  newList();
                }}
                className="min-w-0 flex-1 basis-60"
              />
              <SelectField
                aria-label="Filter by state"
                value={filter}
                disabled={busy}
                onChange={(v) => {
                  setFilter(v);
                  newList();
                }}
                className="w-full sm:w-56"
              >
                <option value="">Any state</option>
                {groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label} ({o.count})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </SelectField>
            </>
          ) : null}
        </div>

        {/* Hidden, not unmounted: a typed search survives a look at another source. */}
        <div hidden={source !== "google"}>
          <GoogleForm busy={busy || searching} searching={searching} onSearch={(q) => void search(q)} />
        </div>

        {source === "paste" ? (
          <div className="flex flex-col gap-3">
            <TextAreaField
              label="Google Place IDs"
              placeholder="One per line"
              value={pasted}
              onChange={paste}
              disabled={busy}
              spellCheck={false}
              rows={4}
            />
            <FileField
              label="Upload CSV or TXT"
              accept=".csv,.txt,text/csv,text/plain"
              disabled={busy}
              onText={(text) => paste(pasted ? `${pasted}\n${text}` : text)}
            />
          </div>
        ) : null}

        {findError[source] ? <Notice>{findError[source]}</Notice> : null}
        {source === "mesita" && catalog.error ? (
          <Notice tone="warning">
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1">
                Loaded {catalog.places.length}, then stopped: {catalog.error}
              </p>
              <Button tone="secondary" size="sm" onClick={catalog.retry}>
                Retry
              </Button>
            </div>
          </Notice>
        ) : null}
        {source === "google" && failedQueries.length > 0 ? (
          <Notice>
            {failedQueries.map((q) => (
              <p key={q.query}>
                {q.query}: {q.error}
              </p>
            ))}
          </Notice>
        ) : null}
        {source === "google" && google?.mesitaLookupError ? (
          <Notice tone="warning">
            Couldn&apos;t check which places are already on Mesita: {google.mesitaLookupError}. Create skips the ones that are.
          </Notice>
        ) : null}
        {source === "google" && google && (google.filteredOutCount > 0 || emptyQueries.length > 0) ? (
          <p className="text-muted-foreground text-xs">
            {[
              google.filteredOutCount > 0 ? `${google.filteredOutCount} removed by the place rules` : null,
              emptyQueries.length > 0 ? `Nothing for ${emptyQueries.map((q) => q.query).join(", ")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>

      <div className="border-border -mx-4 mt-4 border-t sm:-mx-6">
        {shown.length > 0 ? (
          <PlacesTable
            rows={view.rows}
            lastHead={source === "google" ? "Google rating" : "Has"}
            picked={picked}
            results={results}
            locked={busy}
            onPick={(key) =>
              setPicked((s) => {
                const next = new Set(s);
                if (!next.delete(key)) next.add(key);
                return next;
              })
            }
            onPickPage={togglePage}
          />
        ) : loading ? (
          <div className="px-4 sm:px-6">
            <Spinner label="Loading places" />
          </div>
        ) : (
          <EmptyState className="m-4 sm:m-6">{emptyText}</EmptyState>
        )}
      </div>

      <div className="border-border bg-card sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center gap-3 rounded-b-2xl border-t px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6">
        {pickedRows.length > 0 ? (
          <ActionBar
            picked={pickedRows}
            running={running}
            onRun={(action, targets) => void run(action, targets)}
            onClear={() => setPicked(NONE)}
          />
        ) : (
          <>
            <span className="text-sm tabular-nums" aria-live="polite">
              {summary ??
                (shown.length === 0
                  ? loading
                    ? "Loading…"
                    : "No places"
                  : view.pages > 1
                    ? `${view.from} to ${view.to} of ${view.total}`
                    : placesWord(view.total))}
              {!summary && source === "mesita" && catalog.loading && shown.length > 0 ? ", loading more…" : ""}
              {!summary && source === "mesita" && capped ? ` (${catalog.total} on Mesita, not all loaded)` : ""}
            </span>
            {view.pages > 1 ? (
              <span className="flex gap-2">
                <Button tone="secondary" size="icon" aria-label="Previous page" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}>
                  <ChevronLeft aria-hidden className="h-4 w-4" />
                </Button>
                <Button tone="secondary" size="icon" aria-label="Next page" disabled={view.page >= view.pages} onClick={() => setPage(view.page + 1)}>
                  <ChevronRight aria-hidden className="h-4 w-4" />
                </Button>
              </span>
            ) : null}
            <span className="flex flex-wrap items-center gap-1 sm:ml-auto">
              {copyNote ? (
                <span className="text-muted-foreground text-xs" role="status">
                  {copyNote}
                </span>
              ) : null}
              {failedIds.length > 0 ? (
                <Button tone="ghost" size="sm" onClick={() => void copy(failedIds, "Failed IDs")}>
                  Copy failed IDs
                </Button>
              ) : null}
              {nextPick.length > 0 && !loading ? (
                <Button tone="ghost" size="sm" onClick={() => setPicked(new Set(nextPick.map((r) => r.key)))}>
                  Pick {nextPick.length === pickable.length ? `all ${nextPick.length}` : `${ran.size > 0 ? "next" : "first"} ${nextPick.length}`}
                </Button>
              ) : null}
              {pickable.length > 0 ? (
                <>
                  <Button tone="ghost" size="sm" onClick={() => void copy(pickable.map((r) => r.googleId ?? ""), "IDs")}>
                    Copy IDs
                  </Button>
                  <Button
                    tone="ghost"
                    size="sm"
                    onClick={() =>
                      source === "google" && google
                        ? saveCsv("google-search", googleCsv(google))
                        : saveCsv("places", listCsv(shown))
                    }
                  >
                    Download CSV
                  </Button>
                </>
              ) : null}
              {source === "mesita" && !catalog.loading ? (
                <Button
                  tone="ghost"
                  size="sm"
                  onClick={() => {
                    newList();
                    setFresh(new Map());
                    catalog.reload();
                  }}
                >
                  Reload
                </Button>
              ) : null}
            </span>
          </>
        )}
      </div>
    </section>
  );
}
