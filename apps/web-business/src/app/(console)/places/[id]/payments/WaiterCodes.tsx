"use client";

// WAITER CODES (MESITA-5796; Pato 2026-12-04, Genesis E1 point 3: "a list of
// codes in the Business Console with create, rename, disable"). Mounted in
// the Visit Checkout box on Offers, under the Pay Bill switch and the cash
// waiting list. The owner makes one code per waiter and names it; the
// waiter types it at checkout.
//
//   rows      name · Active or Disabled · bills the code handled in the last
//             30 days. Never the code: the server keeps only a keyed hash.
//   Add       a name, then the server's answer shows the new code ONCE in the
//             dialog, with Copy. Only Done or Escape close that step, never a
//             click outside it (MESITA-5897): closing drops the digits from
//             memory for good; "New code" on an active row issues other
//             digits. A disabled row offers no new code: enable it first.
//   Rename    in place; Disable asks once; Enable does not.
//   read-only a member who cannot manage the place sees names and states and
//             no button; the server refuses them anyway (403 owner_only).
//   notice    Pay Bill on and no active code: waiters will need one once
//             Mesita turns codes on.
//
// The doors are business-waiter-codes-list and business-waiter-code-save
// (MESITA-5767). Explanations read from the console's catalogs (useT);
// buttons stay English, the console's rule (MESITA-5825). A refusal shows the
// server's sentence; an unknown outcome re-reads the list, never a guess.

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/useT";
import { listWaiterCodes, saveWaiterCode, type WaiterCode } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { ReturnFocus, useModalKeys } from "@/lib/use-modal-keys";
import { LoadFailed } from "@/components/shell/Page";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { ACTION, QUIET, ROW, ROWS, STACK, STACK_TEXT } from "./rows";

const FIELD = "border-border bg-card focus:border-foreground h-10 w-full rounded-lg border px-3 text-sm outline-none disabled:opacity-50";
/** The server's limit on a name (NAME_MAX in _shared/business/waiter-codes.ts),
 *  in characters (code points), as the server counts: an input's maxLength
 *  counts UTF-16 units, so an emoji would count twice. */
const NAME_MAX = 40;
const clipName = (v: string) => (v.length <= NAME_MAX ? v : Array.from(v).slice(0, NAME_MAX).join(""));

type Load = { state: "loading" } | { state: "error"; error: string } | { state: "ready"; codes: WaiterCode[] };

/** The dialog: a name to add, then the code shown once. */
type Dialog = { step: "name" } | { step: "code"; name: string; digits: string; fresh: boolean };

/** A refusal carries the server's code; no code, or 500 `internal`, is unknown. */
const refused = (r: { code?: string | null }) => !!r.code && r.code !== "internal";

export function WaiterCodes({ placeId, canEdit, payBillOn }: { placeId: string; canEdit: boolean; payBillOn: boolean }) {
  const t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // One save at a time: the row id, or "add".
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // MESITA-6029: Tab stays in the box, Escape closes it (not while a call
  // runs), and focus goes back to the button that opened it.
  const box = useRef<HTMLDivElement | null>(null);
  useModalKeys(box, dialog !== null, () => {
    if (busy === null) close();
  });

  const read = useCallback(
    () => attempt(listWaiterCodes(placeId)).then((r): Load => (r.ok ? { state: "ready", codes: r.data } : { state: "error", error: r.error })),
    [placeId],
  );
  const reload = useCallback(async () => setLoad(await read()), [read]);

  // The first read, once the box is on screen; a stale answer never lands.
  useEffect(() => {
    let live = true;
    void read().then((next) => {
      if (live) setLoad(next);
    });
    return () => {
      live = false;
    };
  }, [read]);

  const codes = load.state === "ready" ? load.codes : [];
  const anyActive = codes.some((c) => !c.disabled);

  /** One save. On success the row is the server's; on an unknown outcome the list is re-read. */
  async function save(key: string, change: Parameters<typeof saveWaiterCode>[1]) {
    setBusy(key);
    setError(null);
    try {
      const r = await attempt(saveWaiterCode(placeId, change));
      if (!r.ok) {
        setError(r.error);
        if (!refused(r)) await reload();
        return null;
      }
      setLoad((cur) => {
        if (cur.state !== "ready") return cur;
        const had = cur.codes.find((c) => c.id === r.data.code.id);
        const row: WaiterCode = { ...r.data.code, bills_30d: had?.bills_30d ?? 0 };
        return { state: "ready", codes: had ? cur.codes.map((c) => (c.id === row.id ? row : c)) : [row, ...cur.codes] };
      });
      return r.data;
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const r = await save("add", { name: trimmed });
    if (r?.digits) {
      setName("");
      setCopied(false);
      setDialog({ step: "code", name: r.code.name, digits: r.digits, fresh: true });
    }
  }

  async function newCode(row: WaiterCode) {
    if (!window.confirm(t("waiterCodes.confirmNewCode", { name: row.name }))) return;
    const r = await save(row.id, { id: row.id, new_code: true });
    if (r?.digits) {
      setCopied(false);
      setDialog({ step: "code", name: r.code.name, digits: r.digits, fresh: false });
    }
  }

  async function rename() {
    if (!renaming) return;
    const trimmed = renaming.name.trim();
    const row = codes.find((c) => c.id === renaming.id);
    if (!trimmed || trimmed === row?.name) return setRenaming(null);
    if (await save(renaming.id, { id: renaming.id, name: trimmed })) setRenaming(null);
  }

  /** Closing drops the digits: they live nowhere else. */
  function close() {
    setDialog(null);
    setError(null);
    setName("");
    setCopied(false);
  }

  return (
    <section className="border-border border-t" data-waiter-codes aria-labelledby="waiter-codes-title">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-sm sm:px-6">
        <div className="min-w-0 flex-1">
          <h3 id="waiter-codes-title" className="font-semibold">
            {t("waiterCodes.title")}
          </h3>
          <p className="text-muted-foreground">{t("waiterCodes.about")}</p>
        </div>
        {canEdit ? (
          <button
            type="button"
            className={ACTION}
            disabled={load.state !== "ready" || busy !== null}
            onClick={() => {
              setError(null);
              setDialog({ step: "name" });
            }}
          >
            Add waiter
          </button>
        ) : null}
      </div>

      {payBillOn && load.state === "ready" && !anyActive ? (
        <p className="border-border border-t px-5 py-3 text-sm text-amber-800 sm:px-6 dark:text-amber-300" data-waiter-codes-notice>
          {t("waiterCodes.needCode")}
        </p>
      ) : null}

      {load.state === "loading" ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm sm:px-6" aria-busy="true">
          {t("waiterCodes.loading")}
        </p>
      ) : load.state === "error" ? (
        // MESITA-5948: the shell's failure, in place; Try again re-reads the
        // list without reloading the Offers page under it.
        <div className="border-border border-t px-5 py-4 sm:px-6" data-waiter-codes-error>
          <LoadFailed
            inline
            title={t("waiterCodes.loadError")}
            message={load.error}
            onRetry={() => {
              setLoad({ state: "loading" });
              void reload();
            }}
          />
        </div>
      ) : codes.length === 0 ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm sm:px-6" data-waiter-codes-empty>
          {t("waiterCodes.empty")}
        </p>
      ) : (
        <ul className={ROWS}>
          {codes.map((row) => {
            const editing = renaming?.id === row.id;
            const rowBusy = busy === row.id;
            return (
              <li key={row.id} className={cn(ROW, STACK)} data-waiter-code={row.disabled ? "disabled" : "active"}>
                <div className={STACK_TEXT}>
                  {editing ? (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void rename();
                      }}
                    >
                      <input
                        className={FIELD}
                        aria-label={t("waiterCodes.nameLabel")}
                        autoFocus
                        value={renaming.name}
                        disabled={rowBusy}
                        onChange={(e) => setRenaming({ id: row.id, name: clipName(e.target.value) })}
                        onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                      />
                    </form>
                  ) : (
                    <p className={cn("font-medium break-words", row.disabled && "text-muted-foreground")}>{row.name}</p>
                  )}
                  <p className="text-muted-foreground">
                    {row.disabled ? t("waiterCodes.disabled") : t("waiterCodes.active")} · {t("waiterCodes.bills", { count: row.bills_30d })}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                    {editing ? (
                      <>
                        <button type="button" className={ACTION} disabled={rowBusy} onClick={() => void rename()}>
                          {rowBusy ? "Saving…" : "Save"}
                        </button>
                        <button type="button" className={cn(ACTION, QUIET)} disabled={rowBusy} onClick={() => setRenaming(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={cn(ACTION, QUIET)}
                          disabled={busy !== null}
                          onClick={() => {
                            setError(null);
                            setRenaming({ id: row.id, name: row.name });
                          }}
                        >
                          Rename
                        </button>
                        {row.disabled ? null : (
                          <button type="button" className={cn(ACTION, QUIET)} disabled={busy !== null} onClick={() => void newCode(row)}>
                            New code
                          </button>
                        )}
                        <button
                          type="button"
                          className={cn(ACTION, row.disabled ? undefined : QUIET)}
                          disabled={busy !== null}
                          onClick={() => {
                            if (!row.disabled) {
                              if (!window.confirm(t("waiterCodes.confirmDisable", { name: row.name }))) return;
                              void save(row.id, { id: row.id, disabled: true });
                            } else void save(row.id, { id: row.id, disabled: false });
                          }}
                        >
                          {rowBusy ? "Saving…" : row.disabled ? "Enable" : "Disable"}
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {error && !dialog ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-5 mb-4 sm:mx-6")}>
          {error}
        </p>
      ) : null}
      {!canEdit && load.state === "ready" ? <p className="text-muted-foreground px-5 pb-4 text-sm sm:px-6">{t("waiterCodes.readOnly")}</p> : null}

      {dialog ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="presentation"
          // A click outside closes the name step; the code step closes only on
          // Done or Escape, so one stray click never loses the digits.
          onClick={() => busy === null && dialog?.step === "name" && close()}
        >
          <div
            ref={box}
            role="dialog"
            aria-modal="true"
            aria-labelledby="waiter-code-dialog-title"
            className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ReturnFocus />
            {dialog.step === "name" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void add();
                }}
              >
                <h2 id="waiter-code-dialog-title" className="text-base font-semibold">
                  {t("waiterCodes.addTitle")}
                </h2>
                <label className="mt-4 block">
                  <span className="text-muted-foreground mb-1 block">{t("waiterCodes.nameLabel")}</span>
                  <input
                    className={FIELD}
                    autoFocus
                    autoComplete="off"
                    value={name}
                    disabled={busy !== null}
                    onChange={(e) => setName(clipName(e.target.value))}
                  />
                </label>
                {error ? (
                  <p role="alert" className={cn(ERROR_BOX_CLASS, "mt-3")}>
                    {error}
                  </p>
                ) : null}
                <div className="mt-6 flex justify-end gap-2">
                  <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} disabled={busy !== null} onClick={close}>
                    Cancel
                  </button>
                  <button type="submit" className={PILL_BUTTON_CLASS} disabled={busy !== null || !name.trim()}>
                    {busy === "add" ? "Adding…" : "Add"}
                  </button>
                </div>
              </form>
            ) : (
              <div data-waiter-code-shown>
                <h2 id="waiter-code-dialog-title" className="text-base font-semibold">
                  {dialog.fresh ? t("waiterCodes.codeFor", { name: dialog.name }) : t("waiterCodes.newCodeFor", { name: dialog.name })}
                </h2>
                <p className="mt-4 text-center font-mono text-5xl font-semibold tracking-[0.3em] tabular-nums" aria-live="polite">
                  {dialog.digits}
                </p>
                <p className="mt-4 font-medium">{t("waiterCodes.shownOnce")}</p>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    className={cn(PILL_BUTTON_CLASS, QUIET)}
                    onClick={() => {
                      void navigator.clipboard?.writeText(dialog.digits).then(
                        () => setCopied(true),
                        () => setCopied(false),
                      );
                    }}
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button type="button" className={PILL_BUTTON_CLASS} autoFocus onClick={close}>
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
