"use client";

// Claim your place (MESITA-3103; Google search + Add and claim MESITA-3112).
// One field, searched as you type (Google's names through the Admin &
// Business Searchbar Pipeline, the way the consumer app's Add a place searches).
// A place Mesita holds opens its claim form; a Google listing Mesita doesn't
// hold yet says "Not on Mesita yet" and Add and claim adds it
// (business-place-create), then opens the same claim form. Adding a
// place grants nothing: Mesita still reviews the claim.
// The same field heads Places (MESITA-3126), and it is the same for everyone,
// Mesita staff included (Pato, MESITA-3142: "you need to verify a place
// before you can open it"): a place Mesita holds says Claim, a Google listing
// says Add and claim, and only a place you already run says Open. A
// Google-only row opens Google's preview first (MESITA-3138): hero photo,
// category, stars and address. Claim, and Add and claim once the place is
// added, open the claim flow in a modal (MESITA-3139): a call to the
// listing's phone with a code, or Mesita checks by hand. Before anything is
// typed it shows preliminary results (MESITA-3147, as admin's Find opens):
// Mesita places, most reviewed first, when Discovery's Admin & Business
// Searchbar box has "Show results on an empty query" on.
//
// MESITA-5769: a new owner's Places is this box alone, titled "Find your
// place" (`title="find"`); beside Selected and Yours it keeps Pato's "All".
// While a search runs the list says so; a failed search keeps the field and
// offers Try again. Sentences come from the catalogs (search.*, add.*);
// buttons stay English.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { createPlace, findPlaces, type ClaimablePlace, type FoundPlace } from "@/lib/business-api";
import { Card } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { AddPlaceDialog } from "./AddPlaceDialog";
import { ClaimDialog } from "./ClaimDialog";
import { INPUT_BASE } from "@/components/ui/manage";
import { claimHref, placeTabHref } from "@/lib/routes";
import { attempt } from "@/lib/attempt";

const MIN_QUERY = 2;
const SEARCH_DELAY_MS = 400;

const MINE_KEY: Record<NonNullable<FoundPlace["mine"]>, string> = {
  owner: "search.mineOwner",
  pending: "search.minePending",
  expired: "search.mineExpired",
};

const CREATE_ERROR_KEY: Record<string, string> = {
  create_quota_exceeded: "search.quotaExceeded",
  account_deleted: "search.accountDeleted",
};

function newSessionToken(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function Thumb({ photo }: { photo: string | null }) {
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo} alt="" className="size-12 shrink-0 rounded-xl object-cover" />;
  }
  return <span className="bg-muted size-12 shrink-0 rounded-xl" />;
}

export function ClaimSearch({ title = "all" }: { title?: "all" | "find" }) {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<FoundPlace[] | null>(null);
  // The empty query's preliminary results, read once.
  const [preliminary, setPreliminary] = useState<FoundPlace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  // The Google-only row whose preview dialog is open.
  const [picked, setPicked] = useState<FoundPlace | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  // The place whose claim modal is open, and whether it was just added.
  const [claiming, setClaiming] = useState<{ place: ClaimablePlace; added: boolean; enriching: boolean } | null>(null);
  // One Google session per search run; a new run after a pick gets a new one.
  const session = useRef<string | null>(null);
  const seq = useRef(0);

  // A submitted query too short to search says so instead of doing nothing.
  const [tooShort, setTooShort] = useState(false);

  async function search(text: string) {
    const query = text.trim();
    if (query.length < MIN_QUERY) {
      setTooShort(true);
      return;
    }
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    session.current ??= newSessionToken();
    const r = await attempt(findPlaces({ q: query, sessionToken: session.current }));
    if (mine !== seq.current) return; // a newer search answered first
    setBusy(false);
    if (!r.ok) setError(r.error);
    else setRows(r.data);
  }

  useEffect(() => {
    let live = true;
    // attempt(): a read that never answers leaves the preliminary list empty.
    void attempt(findPlaces({ q: "" })).then((r) => {
      if (live && r.ok) setPreliminary(r.data);
    });
    return () => {
      live = false;
    };
  }, []);

  // Search as you type, after a short pause.
  useEffect(() => {
    if (q.trim().length < MIN_QUERY) return;
    const t = setTimeout(() => void search(q), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [q]);

  async function add(p: FoundPlace) {
    if (!p.google_place_id || adding) return;
    setAdding(p.google_place_id);
    setAddError(null);
    const r = await attempt(createPlace(p.google_place_id));
    if (!r.ok) {
      setAdding(null);
      setAddError(r.code && CREATE_ERROR_KEY[r.code] ? t(CREATE_ERROR_KEY[r.code]) : r.error);
      return;
    }
    session.current = null;
    // The new place, with its listing phone, for the claim modal.
    const found = await attempt(findPlaces({ placeId: r.data.placeId }));
    setAdding(null);
    setPicked(null);
    const hit = found.ok ? found.data[0] : null;
    if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added: r.data.created, enriching: r.data.enriching });
    else router.push(claimHref(r.data.placeId, { added: r.data.created }));
  }

  const typed = q.trim().length >= MIN_QUERY;
  const empty = typed && rows !== null && rows.length === 0 && !busy;
  // Until anything is typed, the list is the preliminary results. Typed text
  // shows only its own answer: never another query's rows under it.
  const shown = typed ? rows : preliminary;
  const unnamed = t("places.unnamed");

  return (
    <Card className="flex flex-col gap-4">
      {/* All (Pato, MESITA-3151: places you don't manage, in one word). Say
          what to type (MESITA-3149): the search finds places by their Google
          name, not by what the owner calls them. */}
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{title === "find" ? t("search.findTitle") : "All"}</h2>
        <p className="text-muted-foreground text-sm">{title === "find" ? t("search.findSub") : t("search.allSub")}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search(q);
        }}
        className="flex gap-2"
      >
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            // The rows answered the old text: drop them, and let no search
            // still running for it land under the new text.
            seq.current++;
            setRows(null);
            setBusy(false);
            setError(null);
            setTooShort(false);
          }}
          placeholder={t("search.placeholder")}
          className={`${INPUT_BASE} h-11 min-w-0 px-3`}
          aria-label={t("search.aria")}
          enterKeyHint="search"
          autoFocus={title === "find"}
        />
        <button
          type="submit"
          disabled={busy}
          aria-label="Search"
          className="bg-foreground text-background inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60 sm:px-5"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
          <span className="hidden sm:inline">{busy ? "Searching…" : "Search"}</span>
        </button>
      </form>
      {tooShort && !typed ? <p className="text-muted-foreground text-sm">{t("search.tooShort", { n: MIN_QUERY })}</p> : null}
      {busy && typed ? (
        <p role="status" className="text-muted-foreground inline-flex items-center gap-2 text-sm">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> {t("search.searching")}
        </p>
      ) : null}
      {error ? (
        <div role="alert" className="bg-destructive/5 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
          <p className="text-destructive text-sm">
            {t("search.failed")} {error}
          </p>
          <button type="button" onClick={() => void search(q)} className="border-border hover:bg-muted/60 rounded-full border px-3 py-1.5 text-sm font-semibold">
            Try again
          </button>
        </div>
      ) : null}
      {empty ? <p className="text-muted-foreground text-sm">{t("search.empty")}</p> : null}
      {!typed && shown && shown.length > 0 ? (
        <p className="type-eyebrow text-muted-foreground -mb-2">{t("search.onMesita")}</p>
      ) : null}
      {shown && shown.length > 0 && !empty ? (
        <ul className="divide-border divide-y">
          {shown.map((p) =>
            p.id ? (
              <li key={p.id}>
                {p.mine === "owner" ? (
                  <Link href={placeTabHref(p.id, "profile")} className="hover:bg-muted/50 flex items-center gap-4 px-1 py-3">
                    <Thumb photo={p.photo} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name ?? unnamed}</span>
                      <span className="text-muted-foreground block truncate text-sm">{p.mine ? t(MINE_KEY[p.mine]) : (p.address ?? "")}</span>
                    </span>
                    <span className="border-border shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold">Open</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setClaiming({ place: p as ClaimablePlace, added: false, enriching: false })}
                    className="hover:bg-muted/50 flex w-full items-center gap-4 px-1 py-3 text-left"
                  >
                    <Thumb photo={p.photo} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name ?? unnamed}</span>
                      <span className="text-muted-foreground block truncate text-sm">
                        {p.mine ? t(MINE_KEY[p.mine]) : p.claimed_by ? t("search.claimedBy", { who: p.claimed_by }) : (p.address ?? "")}
                      </span>
                    </span>
                    <span className="border-border shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold">{p.claimed_by && !p.mine ? "Claimed" : "Claim"}</span>
                  </button>
                )}
              </li>
            ) : (
              <li key={p.google_place_id ?? p.name}>
                <button
                  type="button"
                  onClick={() => {
                    setAddError(null);
                    setPicked(p);
                  }}
                  className="hover:bg-muted/50 flex w-full items-center gap-4 px-1 py-3 text-left"
                >
                  <Thumb photo={null} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name ?? unnamed}</span>
                    <span className="text-muted-foreground block truncate text-sm">
                      {t("search.notOnMesita")}
                      {p.address ? ` · ${p.address}` : ""}
                    </span>
                  </span>
                  <span className="bg-foreground text-background inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold">
                    <Plus className="size-4" aria-hidden />
                    Add and claim
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      ) : null}
      <AddPlaceDialog
        place={picked}
        label="Add and claim"
        adding={!!picked && adding === picked.google_place_id}
        error={addError}
        onConfirm={() => picked && void add(picked)}
        onClose={() => setPicked(null)}
      />
      <ClaimDialog
        place={claiming?.place ?? null}
        added={claiming?.added ?? false}
        enriching={claiming?.enriching ?? false}
        onClose={() => setClaiming(null)}
      />
    </Card>
  );
}
