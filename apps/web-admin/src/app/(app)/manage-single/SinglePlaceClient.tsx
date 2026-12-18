"use client";

// Single Place › Find — the picker in front of the place surface
// (MESITA-2084, MESITA-2086). One box, read two ways: a Google Place ID looks
// the place up by its identity spine; anything else is a word, and a word
// asks Google (Autocomplete and Text Search; MESITA-2896), and draws one
// table of every place they returned. Opening the page lists every Mesita
// place and leaves the field open: no Google call, and the field is not an
// autocomplete (MESITA-2172). Enter is the deep search. A hit
// OPENS the place at
// the place page, in the Business app (MESITA-3104).
// Create (from a Google Place ID, or a table row) and Enrich (a held row)
// are the writes this page makes itself. Enrich is the one Enrich the Admin
// card runs: the whole pipeline, replacing what it finds (MESITA-2799).
// Reviews stay a separate reload.

import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import {
  createPlaceFromGooglePlaceId,
  searchPlacesByGoogleIds,
  type PlaceHit,
  type SuggestHit,
} from "@/app/(app)/manage-multiple/actions";
import {
  Button,
  Notice,
  SectionCard,
  Skeleton,
  TextField,
} from "@/components/admin-ui";
import { businessPlaceHref } from "@/lib/business-url";

import {
  catalogueList,
  mergeFindResults,
  type FindRow,
  type SourceResult,
} from "./find-results";
import {
  loadCatalogueWithTotal,
  searchAutocompleteSource,
  searchTextSource,
} from "./find-sources";
import { DEFAULT_NAME_ADMIN, type NameAdminConfig } from "../filters-config/catalog";
import { FindResults } from "./FindResults";
import { AbsentCard } from "./AbsentCard";
import { peekGoogle } from "./peek-google";
import { classifyLookup } from "./single-place-lookup";
import type { Note, View } from "./single-place-view";
import { useEnrichRows } from "./use-enrich-rows";
import { useRowCreates } from "./use-row-creates";

export function SinglePlaceClient({
  createOnOpen = true,
  find: findCaps = DEFAULT_NAME_ADMIN,
}: {
  /** Creation › "Create the profile on open · admin app" (MESITA-2298). */
  createOnOpen?: boolean;
  /** Discovery › Word by Admin (MESITA-2322). Autocomplete rows, Text
   *  Search rows and the empty query are read here. */
  find?: NameAdminConfig;
} = {}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"find" | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  // The opening list is on its way (nothing is, with the empty query off).
  const [listing, setListing] = useState(findCaps.emptyQuery);
  const [note, setNote] = useState<Note | null>(null);
  // The catalogue, read once per page life, and again after an Enrich (its
  // states moved) or, for the list, after a Create (one more place).
  const [catalog, setCatalog] = useState<PlaceHit[] | null>(null);
  const [catalogTotal, setCatalogTotal] = useState<number | null>(null);
  // `findSeq` drops a reply that lands after a newer Find and keys the table,
  // so its Show more resets. `added` (Google Place ID → Mesita id) and
  // `rowNotes` are this page's Adds.
  const findSeq = useRef(0);
  const [tableKey, setTableKey] = useState(0);
  const isBusy = busy !== null;
  const { added, rowNotes, setRowNotes, addRow, openGoogleRow } = useRowCreates({
    isBusy,
    open,
    placeCreated,
  });
  const { startingIds, enrichingIds, setEnrichingIds, enrichErrors, enrichRow } = useEnrichRows({
    added,
    setCatalog,
    setCatalogTotal,
  });

  const lookup = useMemo(() => classifyLookup(text), [text]);

  /** A fresh catalogue read is the truth about Enriching: each row's
   *  `placeHit.enriching` says it now, so this page's own marks go. */
  function takeCatalogue(places: PlaceHit[], total: number) {
    setCatalog(places);
    setCatalogTotal(total);
    setEnrichingIds((s) => (s.size === 0 ? s : new Set()));
  }

  // A place opens in the Business app (MESITA-3104), where its whole page
  // lives now.
  function open(placeId: string) {
    window.location.assign(businessPlaceHref(placeId, "admin"));
  }

  async function find() {
    if (isBusy) return;
    setBusy("find");
    setError(null);
    setNote(null);
    findSeq.current += 1;
    setRowNotes({});
    try {
      if (lookup.kind === "empty") {
        if (findCaps.emptyQuery) await findCatalogue();
        else setView(null);
      }
      else if (lookup.kind === "google_place_id") await findByGoogleId(lookup.id);
      else await findByName(lookup.query);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  /** Empty Find: every Mesita place from the catalogue only (MESITA-2172). */
  async function findCatalogue() {
    const seq = findSeq.current;
    if (catalog && catalogTotal != null) {
      if (findSeq.current !== seq) return;
      setTableKey(seq);
      setView({
        kind: "matches",
        query: "",
        variant: "catalogue",
        result: catalogueList(catalog, catalogTotal),
      });
      return;
    }
    const all = await loadCatalogueWithTotal();
    if (findSeq.current !== seq) return;
    if (all.status === "error") {
      setError(`Catalogue failed: ${all.error}`);
      setView(null);
      return;
    }
    takeCatalogue(all.data.places, all.data.total);
    setTableKey(seq);
    setView({
      kind: "matches",
      query: "",
      variant: "catalogue",
      result: catalogueList(all.data.places, all.data.total),
    });
  }

  useEffect(() => {
    findSeq.current += 1;
    if (findCaps.emptyQuery) {
      void findCatalogue()
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => setListing(false));
    }
    // Mount only. The list loads without locking the field. Enter is the
    // deep search; an empty submit calls findCatalogue itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function findByGoogleId(googleId: string) {
    const r = await searchPlacesByGoogleIds([googleId]);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const hit = r.data.find((p) => p.google_place_id === googleId) ?? r.data[0] ?? null;
    if (hit) {
      open(hit.id);
      return;
    }
    const peek = await peekGoogle(googleId);
    setView({ kind: "absent", googleId, google: peek.place, note: peek.note });
  }

  /** Text Search and Autocomplete, together. The table draws when both
   *  settle, so no row moves after it appears. The catalogue only says which hits
   *  Mesita already holds; it is not a search. */
  async function findByName(query: string) {
    const seq = findSeq.current;
    // A fresh read keeps its total too, so the next empty Find lists from
    // the cache. `total: null` is the cache answering.
    const catalogue: Promise<SourceResult<{ places: PlaceHit[]; total: number | null }>> = catalog
      ? Promise.resolve({ status: "ok", data: { places: catalog, total: null } })
      : loadCatalogueWithTotal();
    const [all, textSearch, autocomplete] = await Promise.all([
      catalogue,
      searchTextSource(query, findCaps.textCount),
      findCaps.autoCount > 0
        ? searchAutocompleteSource(query)
        : Promise.resolve<SourceResult<SuggestHit[]>>({ status: "ok", data: [] }),
    ]);
    if (findSeq.current !== seq) return;
    let held: PlaceHit[] = [];
    if (all.status === "error") {
      setError(
        `Catalogue failed: ${all.error}. On Mesita reads Text Search's own lookup only, and the states of held places are unknown.`,
      );
    } else {
      held = all.data.places;
      if (all.data.total != null) takeCatalogue(all.data.places, all.data.total);
    }
    setTableKey(seq);
    setView({
      kind: "matches",
      query,
      variant: "search",
      result: mergeFindResults({
        catalog: held,
        autocomplete,
        text: textSearch,
      }),
    });
  }

  /** A held row opens its place; held per Text Search's join alone (no id
   *  yet) takes the identity lookup, which opens it. */
  async function openRow(row: FindRow) {
    if (isBusy) return;
    const id = row.mesitaId ?? (row.googleId ? added.get(row.googleId) : undefined);
    if (id) {
      open(id);
      return;
    }
    if (!row.googleId) return;
    setBusy("find");
    setError(null);
    setNote(null);
    try {
      await findByGoogleId(row.googleId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  /** A new place: the cached catalogue still answers which hits Mesita
   *  holds (`added` carries the new one), so a name search reads no more.
   *  The list would miss it, so its total goes and the next empty Find
   *  reads the catalogue again. No row is invented for it: its states are
   *  the server's to say. */
  function placeCreated() {
    setCatalogTotal(null);
  }

  async function create() {
    if (isBusy || view?.kind !== "absent") return;
    setBusy("create");
    setNote({ state: "running", text: "Creating…" });
    try {
      const r = await createPlaceFromGooglePlaceId(view.googleId);
      if (!r.ok) {
        setNote({ state: "error", text: r.error });
        return;
      }
      if (!r.alreadyExisted) placeCreated();
      setNote({
        state: r.alreadyExisted ? "existed" : "ok",
        text: r.alreadyExisted
          ? "Already on Mesita — opening it"
          : "Created · building — opening it",
      });
      open(r.placeId);
    } catch (err) {
      setNote({
        state: "error",
        text: err instanceof Error ? err.message : "Unexpected error",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        title="Find"
        subtitle="The list is every place Mesita holds. Press Enter to search. A name asks Google. A Google Place ID opens or creates."
        icon={<Search />}
      >
        <form
          className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <TextField
            id="single-place-lookup"
            aria-label="Google Place ID or place name"
            value={text}
            disabled={isBusy}
            onChange={setText}
            placeholder="ChIJ… or a place name"
            autoComplete="off"
            className="w-full"
          />
          <Button
            type="submit"
            pending={busy === "find"}
            disabled={isBusy}
            icon={<Search className="h-3.5 w-3.5" />}
          >
            {busy === "find" ? "Finding…" : "Find"}
          </Button>
        </form>

        {error ? (
          <Notice tone="error" className="mt-5">
            <span className="break-words">{error}</span>
          </Notice>
        ) : null}

        {view == null && (listing || busy === "find") ? <Skeleton variant="table" label="Loading Mesita places" className="mt-5" /> : null}

        {view?.kind === "matches" ? (
          <FindResults
            key={tableKey}
            query={view.query}
            result={view.result}
            added={added}
            notes={rowNotes}
            disabled={isBusy}
            variant={view.variant}
            onOpen={(row) => void openRow(row)}
            onOpenGoogle={createOnOpen ? (row) => void openGoogleRow(row) : undefined}
            onAdd={(row) => void addRow(row)}
            onEnrich={(row) => void enrichRow(row)}
            startingIds={startingIds}
            enrichingIds={enrichingIds}
            enrichErrors={enrichErrors}
          />
        ) : null}
      </SectionCard>

      {view?.kind === "absent" ? (
        <AbsentCard
          view={view}
          busy={busy === "create"}
          disabled={isBusy}
          note={note}
          onCreate={() => void create()}
        />
      ) : null}
    </div>
  );
}
