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
// discovery config has `name.admin.emptyQuery` on.
//
// MESITA-7544 (Pato, 2026-12-20: "the add new place … must be clearer"): its
// own box, titled Add your first place or Add another place, the field inside
// it and the results in two groups, each under what its button does.
// MESITA-7533: a 48px field over one card of 64px rows, as the rest of the page. MESITA-5769: titled "Find your place". MESITA-6720: it sits on
// Places (/places), over your places; /add redirects there.
// While a search runs the list says so; a failed search keeps the field and
// offers Try again. Sentences come from the catalogs (search.*, add.*);
// buttons stay English.
// MESITA-6478, MESITA-6697: when adding is paid (Settings › Places › Creation),
// Add and claim first shows the price (AddTierStep) and pays through Stripe
// Checkout (business-place-create's start); Checkout comes back here with
// ?place_create=<row>, the page asks until the place is created and opens
// its claim. When adding is free, Add and claim adds at once.
// MESITA-6926: a new place is building until its first build ends (about two
// minutes). Every add waits on it, "Building the profile…", asking the same
// door again every 3 s, then opens the claim; after 5 minutes it says the
// place will appear shortly.

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { HEAD_BUTTON, PlaceFace, ROW_LINE, ROW_PILL, ROW_PILL_MAIN } from "@/components/place-manage/SettingsRows";
import { Card } from "@/components/shell/Page";
import { createPlace, findPlaces, getAddTiers, getPaidAdd, startPaidAdd, type AddTiers, type ClaimablePlace, type FoundPlace } from "@/lib/api/claim";
import { useAddCode } from "./AddCodeField";
import { BUILD_POLL_MS, BUILD_WAIT_MS, waitForBuild } from "@/lib/wait-for-build";
import { addPrice } from "./AddTierStep";
import { useT } from "@/i18n/useT";
import { AddPlaceDialog } from "./AddPlaceDialog";
import { ClaimDialog } from "./ClaimDialog";
import { claimHref, placeHomeHref, returnUrl } from "@/lib/routes";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";

const MIN_QUERY = 2;
const SEARCH_DELAY_MS = 400;
/** Checkout's return: ask every 2 s for up to 30 s. */
const RETURN_POLL_MS = 2_000;
const RETURN_POLL_FOR_MS = 30_000;

const MINE_KEY: Record<NonNullable<FoundPlace["mine"]>, string> = {
  owner: "search.mineOwner",
  pending: "search.minePending",
  expired: "search.mineExpired",
};

const CREATE_ERROR_KEY: Record<string, string> = {
  account_deleted: "search.accountDeleted",
};

function newSessionToken(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// A result row (MESITA-7533): the page's 64px row, the whole of it one
// button, its action drawn at the end.
const ROW = cn(ROW_LINE, "hover:bg-muted/50 focus-visible:bg-muted/50 w-full flex-nowrap text-left outline-hidden transition-colors");
const NAME = "block truncate text-[0.9375rem] font-semibold";
const LINE = "text-muted-foreground block truncate";

/** `browse`: nothing typed lists Mesita's places and the field takes the
 *  focus. Off once you run a place, so yours stay right under the field. */
export function ClaimSearch({ browse = true, onCancel, bare = false }: { browse?: boolean; /** Inside a module (MESITA-7548): no title and no box of its own. */ bare?: boolean; /** Closes the box (MESITA-7544); absent where it cannot close: no place yet. */ onCancel?: () => void }) {
  const { bids } = usePlaceTabFlags();
  const t = useT();
  const router = useRouter();
  // The organization's page it is drawn on (MESITA-7545): a Checkout return
  // drops its query here, without leaving, so the claim it opens stays open.
  const home = usePathname();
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
  const [claiming, setClaiming] = useState<{ place: ClaimablePlace; added: boolean } | null>(null);
  // MESITA-6926: the picked place's first build is running; the dialog waits.
  const [building, setBuilding] = useState(false);
  // One Google session per search run; a new run after a pick gets a new one.
  const session = useRef<string | null>(null);
  const seq = useRef(0);

  // A submitted query too short to search says so instead of doing nothing.
  const [tooShort, setTooShort] = useState(false);
  // MESITA-6478: the tier step's read (undefined: not read for this dialog;
  // null: no tiers, the free add), and Checkout's return.
  const [tiers, setTiers] = useState<AddTiers | null | undefined>(undefined);
  // The referral code (MESITA-6759), off either option; kept between places.
  const code = useAddCode(tiers ? [tiers.totalCents] : null);
  const [returnNote, setReturnNote] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const params = useSearchParams();
  const returnRow = params.get("place_create");
  const returnCancelled = params.get("cancel") === "1";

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
    if (!browse) return;
    let live = true;
    // attempt(): a read that never answers leaves the preliminary list empty.
    void attempt(findPlaces({ q: "" })).then((r) => {
      if (live && r.ok) setPreliminary(r.data);
    });
    return () => {
      live = false;
    };
  }, [browse]);

  // Checkout's return (MESITA-6478): ask until the paid place is created,
  // then open its claim; any other end says what happened.
  useEffect(() => {
    if (!returnRow) return;
    let live = true;
    const started = Date.now();
    let buildStarted: number | null = null;
    void (async () => {
      for (;;) {
        const r = await attempt(getPaidAdd(returnRow, returnCancelled));
        if (!live) return;
        if (r.ok && r.data.status === "created" && r.data.placeId && r.data.building) {
          // Created, still building (MESITA-6926): keep asking.
          buildStarted ??= Date.now();
          if (Date.now() - buildStarted >= BUILD_WAIT_MS) return setReturnNote({ text: t("add.buildingSlow"), tone: "info" });
          setReturnNote({ text: t("add.building"), tone: "info" });
          await new Promise((done) => setTimeout(done, BUILD_POLL_MS));
          if (!live) return;
          continue;
        }
        if (r.ok && r.data.status === "created" && r.data.placeId) {
          const found = await attempt(findPlaces({ placeId: r.data.placeId }));
          if (!live) return;
          setReturnNote(null);
          const hit = found.ok ? found.data[0] : null;
          if (hit?.id) {
            setClaiming({ place: hit as ClaimablePlace, added: true });
            router.replace(home);
          } else router.push(claimHref(r.data.placeId, { added: true }));
          return;
        }
        const status = r.ok ? r.data.status : null;
        if (status === "expired" || (returnCancelled && status === "open")) return setReturnNote({ text: t("add.tiers.notFinished"), tone: "info" });
        if (status === "refunded" || status === "refund_pending") return setReturnNote({ text: t("add.tiers.refunded"), tone: "error" });
        if (status === "disputed") return setReturnNote({ text: t("add.tiers.review"), tone: "info" });
        if (Date.now() - started >= RETURN_POLL_FOR_MS) return setReturnNote({ text: t("add.tiers.slow"), tone: "info" });
        setReturnNote({ text: t("add.tiers.waiting"), tone: "info" });
        await new Promise((done) => setTimeout(done, RETURN_POLL_MS));
        if (!live) return;
      }
    })();
    return () => {
      live = false;
    };
  }, [returnRow, returnCancelled, router, t, home]);

  // The tier step's read, once per Add dialog (it writes the add funnel's
  // tier_shown, so it is read when the dialog opens, never on page load).
  function openAdd(p: FoundPlace) {
    setAddError(null);
    setPicked(p);
    setTiers(undefined);
    void attempt(getAddTiers()).then((r) => setTiers(r.ok ? r.data : null));
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    if (q.trim().length < MIN_QUERY) return;
    const t = setTimeout(() => void search(q), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [q]);

  async function add(p: FoundPlace) {
    if (!p.google_place_id || adding || tiers === undefined) return;
    setAdding(p.google_place_id);
    setAddError(null);
    if (tiers) {
      const started = await attempt(
        startPaidAdd({
          googlePlaceId: p.google_place_id,
          name: p.name ?? null,
          returnUrl: returnUrl(home),
          flowId: tiers.flowId,
          partnerCode: code.applied?.code ?? null,
        }),
      );
      if (!started.ok) {
        setAdding(null);
        setAddError(started.code && CREATE_ERROR_KEY[started.code] ? t(CREATE_ERROR_KEY[started.code]) : started.error);
        return;
      }
      if (started.data.kind === "checkout") {
        window.location.assign(started.data.url);
        return;
      }
      if (started.data.kind === "exists") {
        const placeId = started.data.placeId;
        if (started.data.building && !(await waitBuilt(p.google_place_id))) return;
        const found = await attempt(findPlaces({ placeId }));
        setAdding(null);
        setPicked(null);
        const hit = found.ok ? found.data[0] : null;
        if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added: false });
        else router.push(claimHref(placeId, { added: false }));
        return;
      }
      // free: adding is free right now, the free create below.
    }
    const r = await attempt(createPlace(p.google_place_id));
    if (!r.ok) {
      setAdding(null);
      setAddError(r.code && CREATE_ERROR_KEY[r.code] ? t(CREATE_ERROR_KEY[r.code]) : r.error);
      return;
    }
    session.current = null;
    if (r.data.building && !(await waitBuilt(p.google_place_id))) return;
    // The new place, with its listing phone, for the claim modal.
    const found = await attempt(findPlaces({ placeId: r.data.placeId }));
    setAdding(null);
    setPicked(null);
    const hit = found.ok ? found.data[0] : null;
    if (hit?.id) setClaiming({ place: hit as ClaimablePlace, added: r.data.created });
    else router.push(claimHref(r.data.placeId, { added: r.data.created }));
  }

  // MESITA-6926: waits while the place builds, asking the get-or-create door
  // again. False when it gave up: the dialog closes and the page says the
  // place will appear shortly.
  async function waitBuilt(googlePlaceId: string): Promise<boolean> {
    setBuilding(true);
    const end = await waitForBuild(async () => {
      const again = await attempt(createPlace(googlePlaceId));
      return again.ok ? again.data.building : null;
    });
    setBuilding(false);
    if (end === "built") return true;
    setAdding(null);
    setPicked(null);
    setReturnNote({ text: t("add.buildingSlow"), tone: "info" });
    return false;
  }

  const typed = q.trim().length >= MIN_QUERY;
  const empty = typed && rows !== null && rows.length === 0 && !busy;
  // Until anything is typed, the list is the preliminary results. Typed text
  // shows only its own answer: never another query's rows under it.
  const shown = typed ? rows : browse ? preliminary : null;
  const unnamed = t("places.unnamed");
  const onMesita = (shown ?? []).filter((p): p is FoundPlace & { id: string } => Boolean(p.id));
  const onGoogle = (shown ?? []).filter((p) => !p.id);

  const Box = bare ? "div" : Card;
  return (
    <section>
      {bare ? null : (
      <>
      {/* Its own box (MESITA-7544): the title says what it does, Cancel closes it. */}
      <div className="mx-1 mb-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h2 className="font-sans text-xl font-bold break-words">{t(onCancel ? "places.addAnother" : "places.addFirst")}</h2>
          <p className="text-muted-foreground mt-0.5 text-sm">{t("places.addSub")}</p>
        </div>
        {onCancel ? (
          <button type="button" onClick={onCancel} className={cn(HEAD_BUTTON, "border-border bg-card hover:bg-muted")}>
            {t("common.label.cancel")}
          </button>
        ) : null}
      </div>
      </>
      )}
      <Box className={bare ? undefined : "overflow-hidden p-0 sm:p-0"}>
      <div className="flex flex-col gap-3 px-4 py-5 sm:px-6">
      {/* It searches as you type; Enter searches at once. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search(q);
        }}
      >
        <div className="border-foreground bg-card flex h-12 items-center gap-3 rounded-full border px-5 transition-colors">
          {busy ? <Loader2 className="text-muted-foreground size-5 shrink-0 animate-spin" aria-hidden /> : <Search className="size-5 shrink-0" aria-hidden />}
          <input
            id="claim-search"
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
            className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent text-base outline-none sm:text-[0.9375rem]"
            aria-label={t("search.aria")}
            enterKeyHint="search"
            autoFocus
          />
        </div>
      </form>
      {tooShort && !typed ? <p className="text-muted-foreground text-sm">{t("search.tooShort", { n: MIN_QUERY })}</p> : null}
      {busy && typed ? (
        <p role="status" className="text-muted-foreground mx-1 text-sm">
          {t("search.searching")}
        </p>
      ) : null}
      {error ? (
        <div role="alert" className="bg-destructive/5 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
          <p className="text-destructive text-sm">
            {t("search.failed")} {error}
          </p>
          <button type="button" onClick={() => void search(q)} className="border-border hover:bg-muted/60 rounded-full border px-3 py-1.5 text-sm font-semibold">
            {t("common.label.tryAgain")}
          </button>
        </div>
      ) : null}
      {empty ? <p className="text-muted-foreground text-sm">{t("search.empty")}</p> : null}
      </div>
      {/* Two groups, each under what its button does (MESITA-7544). */}
      {onMesita.length > 0 && !empty ? (
        <div className="border-hairline border-t">
          <p className="text-muted-foreground px-4 pt-3.5 pb-1.5 text-sm font-semibold sm:px-6">{t("search.groupOnMesita")}</p>
          <ul className="divide-hairline divide-y">
            {onMesita.map((p) => (
              <li key={p.id}>
                {p.mine === "owner" ? (
                  <Link href={placeHomeHref(p.id, bids)} className={ROW}>
                    <PlaceFace photo={p.photo} />
                    <span className="min-w-0 flex-1">
                      <span className={NAME}>{p.name ?? unnamed}</span>
                      <span className={LINE}>{t(MINE_KEY.owner)}</span>
                    </span>
                    <span className={ROW_PILL}>{t("common.label.open")}</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setClaiming({ place: p as ClaimablePlace, added: false })}
                    className={ROW}
                  >
                    <PlaceFace photo={p.photo} />
                    <span className="min-w-0 flex-1">
                      <span className={NAME}>{p.name ?? unnamed}</span>
                      <span className={LINE}>
                        {p.mine ? t(MINE_KEY[p.mine]) : p.claimed_by ? t("search.claimedBy", { who: p.claimed_by }) : p.address}
                      </span>
                    </span>
                    <span className={p.claimed_by && !p.mine ? ROW_PILL : ROW_PILL_MAIN}>{p.claimed_by && !p.mine ? t("claim.label.claimed") : t("claim.label.claim")}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {onGoogle.length > 0 && !empty ? (
        <div className="border-hairline border-t">
          <p className="text-muted-foreground px-4 pt-3.5 pb-1.5 text-sm font-semibold sm:px-6">{t("search.groupNew")}</p>
          <ul className="divide-hairline divide-y">
            {onGoogle.map((p) => (
              <li key={p.google_place_id ?? p.name}>
                <button
                  type="button"
                  onClick={() => openAdd(p)}
                  className={ROW}
                >
                  <PlaceFace photo={null} />
                  <span className="min-w-0 flex-1">
                    <span className={NAME}>{p.name ?? unnamed}</span>
                    <span className={LINE}>{p.address}</span>
                  </span>
                  <span className={ROW_PILL_MAIN}>{t("claim.label.addAndClaim")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      </Box>
      {returnNote ? (
        <p role="status" className={`mx-1 mt-3 text-sm ${returnNote.tone === "error" ? "text-destructive" : "text-muted-foreground"}`}>
          {returnNote.text}
        </p>
      ) : null}
      <AddPlaceDialog
        place={picked}
        label={tiers ? t("claim.label.payAddAndClaim", { totalCents: addPrice(code.charge(tiers.totalCents)) }) : t("claim.label.addAndClaim")}
        tierStep={tiers ? { tiers, code } : null}
        adding={!!picked && adding === picked.google_place_id}
        building={building}
        error={addError}
        onConfirm={() => picked && void add(picked)}
        onClose={() => setPicked(null)}
      />
      <ClaimDialog
        place={claiming?.place ?? null}
        added={claiming?.added ?? false}
        onClose={() => setClaiming(null)}
      />
    </section>
  );
}
