"use client";

// Credit lines › All places, an ended Commerce account nobody paid
// (MESITA-7130): send it to an agency or a law firm, take it back, say it
// could not be recovered (MESITA-7180), write down the notices given by hand,
// download the case file, and read who did what. Nothing moves by itself, and
// only Could not be recovered tells anyone: the guests whose money it was.

import { useEffect, useState } from "react";
import { Button, ConfirmDialog, Notice, SelectField, Spinner, TextAreaField, TextField } from "@/components/admin-ui";
import { formatDateTime, formatUtcDay } from "@/lib/format";
import { changeCollection, downloadCaseFile, readCollection, type CollectionChange, type CollectionState } from "./actions";

const HOW: Record<CollectionState["notices"][number]["how"], string> = { in_app: "in the app", phone: "by phone", email: "by email", letter: "by letter" };
const WHO = { owner: "the owner", guarantor: "the guarantor" } as const;

/** One line of the history and, under it, what staff wrote. */
export function eventLine(e: CollectionState["events"][number]): string {
  const by = e.by_email ? ` by ${e.by_email}` : "";
  if (e.kind === "sent") return `Sent to ${e.agency}${by}`;
  if (e.kind === "not_recovered") return `Could not be recovered${e.by_email ? `, said ${e.by_email}` : ""}`;
  return `${e.kind === "taken_back" ? "Taken back" : "Case file downloaded"}${by}`;
}
export function noticeLine(n: CollectionState["notices"][number]): string {
  return `Told ${WHO[n.sent_to]} ${HOW[n.how]}${n.by_email ? `, by ${n.by_email}` : ""}`;
}

type Asking = "send" | "take_back" | "not_recovered" | "notice";

const DONE = { send: "is in collection", take_back: "is out of collection, its payment due", not_recovered: "could not be recovered. Its guests are told" } as const;

export function CollectionPanel({
  placeId,
  placeName,
  accountId,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  accountId: string;
  onChanged: (message: string) => Promise<void>;
}) {
  const [state, setState] = useState<{ collection: CollectionState } | { error: string } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [making, setMaking] = useState<"es" | "en" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    readCollection(placeId, accountId).then((r) => {
      if (live) setState(r.ok ? { collection: r.collection } : { error: r.error });
    });
    return () => { live = false; };
  }, [placeId, accountId]);

  const caseFile = async (lang: "es" | "en") => {
    setError(null);
    setMaking(lang);
    try {
      const r = await downloadCaseFile(placeId, accountId, lang);
      if (!r.ok) return setError(r.error);
      const url = URL.createObjectURL(new Blob([r.html], { type: "text/html;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.filename;
      a.click();
      URL.revokeObjectURL(url);
      const now = await readCollection(placeId, accountId);
      if (now.ok) setState({ collection: now.collection });
    } finally {
      setMaking(null);
    }
  };

  if (!state) return <Spinner label="Reading the history" />;
  if ("error" in state) return <Notice>{`Couldn't read the history: ${state.error}`}</Notice>;
  return (
    <>
      <CollectionView collection={state.collection} making={making} error={error} onAsk={setAsking} onCaseFile={(lang) => void caseFile(lang)} />
      {asking ? (
        <CollectionDialog
          key={asking}
          action={asking}
          placeName={placeName}
          hasGuarantor={state.collection.has_guarantor}
          onCancel={() => setAsking(null)}
          onSave={async (change) => {
            const r = await changeCollection(placeId, accountId, change);
            if (!r.ok) return r.error;
            setState({ collection: r.collection });
            setAsking(null);
            if (change.action !== "notice") await onChanged(`${placeName}'s account ${DONE[change.action]}.`);
            return null;
          }}
        />
      ) : null}
    </>
  );
}

export function CollectionView({
  collection: c,
  making,
  error,
  onAsk,
  onCaseFile,
}: {
  collection: CollectionState;
  making: "es" | "en" | null;
  error: string | null;
  onAsk: (a: Asking) => void;
  onCaseFile: (lang: "es" | "en") => void;
}) {
  return (
    <div className="flex flex-col gap-5 text-sm">
      <div className="flex flex-wrap gap-2">
        {c.status === "payment_due" ? <Button tone="secondary" size="sm" onClick={() => onAsk("send")}>Send to collection</Button> : null}
        {c.status === "in_collection" ? <Button tone="secondary" size="sm" onClick={() => onAsk("take_back")}>Take back from collection</Button> : null}
        {c.status === "in_collection" && !c.not_recovered_at ? <Button tone="danger-ghost" size="sm" onClick={() => onAsk("not_recovered")}>Could not be recovered</Button> : null}
        <Button tone="secondary" size="sm" onClick={() => onAsk("notice")}>Add a notice</Button>
      </div>
      <div>
        <div className="font-semibold">Case file</div>
        <p className="text-muted-foreground">One page for an agency or a lawyer. It opens and prints without Mesita, and names no guest. Each download is written below.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button tone="secondary" size="sm" disabled={making !== null} onClick={() => onCaseFile("es")}>{making === "es" ? "Making it…" : "Download in Spanish"}</Button>
          <Button tone="secondary" size="sm" disabled={making !== null} onClick={() => onCaseFile("en")}>{making === "en" ? "Making it…" : "Download in English"}</Button>
        </div>
        {error ? <p role="alert" className="text-destructive mt-2">{error}</p> : null}
      </div>
      <Log title="Collection history" empty="Never sent to collection." rows={c.events.map((e) => ({ at: formatDateTime(e.at), line: eventLine(e), note: e.note }))} />
      <Log
        title="Notices"
        empty="Nobody has been told."
        rows={c.notices.map((n) => ({ at: n.how === "in_app" ? formatDateTime(n.at) : formatUtcDay(n.sent_on), line: noticeLine(n), note: n.note }))}
      />
    </div>
  );
}

function Log({ title, empty, rows }: { title: string; empty: string; rows: { at: string; line: string; note: string | null }[] }) {
  return (
    <div>
      <div className="font-semibold">{title}</div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-border divide-y">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-col gap-x-4 py-2 sm:flex-row">
              <span className="text-muted-foreground shrink-0 sm:w-44">{r.at}</span>
              <span className="min-w-0 break-words">
                {r.line}
                {r.note ? <span className="text-muted-foreground block">{r.note}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ASK: Record<Asking, { title: (place: string) => string; body: string; confirm: string }> = {
  send: {
    title: (p) => `Send ${p}'s debt to collection?`,
    body: "Mesita sends nothing: give the agency the case file yourself. The debt can still be paid in Mesita.",
    confirm: "Send to collection",
  },
  take_back: { title: (p) => `Take ${p}'s debt back from collection?`, body: "Its payment is due again. Tell the agency yourself.", confirm: "Take it back" },
  not_recovered: {
    title: (p) => `Say ${p}'s debt could not be recovered?`,
    body: "Each guest it was owed to is told now that Mesita couldn't recover their money and can't pay it. Mesita does not cover it. The restaurant still owes the debt and can still pay it; then the guests are paid.",
    confirm: "Tell the guests",
  },
  notice: { title: (p) => `Add a notice about ${p}'s debt`, body: "Write down one you already gave. Mesita sends nothing from here.", confirm: "Add it" },
};

export function CollectionDialog({
  action,
  placeName,
  hasGuarantor,
  onSave,
  onCancel,
}: {
  action: Asking;
  placeName: string;
  hasGuarantor: boolean;
  /** Saves, and answers what went wrong, or null. */
  onSave: (change: CollectionChange) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [agency, setAgency] = useState("");
  const [sentTo, setSentTo] = useState<"owner" | "guarantor">("owner");
  const [how, setHow] = useState<"phone" | "email" | "letter">("phone");
  const [sentOn, setSentOn] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = ASK[action];

  const confirm = async () => {
    if (action === "send" && !agency.trim()) return setError("Write the name of the agency or law firm.");
    if (action === "notice" && !sentOn) return setError("Pick the day it was given.");
    if (!note.trim()) return setError("Write a note.");
    setError(null);
    setBusy(true);
    try {
      setError(
        await onSave(
          action === "send"
            ? { action, agency: agency.trim(), note: note.trim() }
            : action === "take_back" || action === "not_recovered"
              ? { action, note: note.trim() }
              : { action, sent_to: sentTo, how, sent_on: sentOn, note: note.trim() },
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      busy={busy}
      error={error}
      title={ask.title(placeName)}
      body={
        <div className="flex flex-col gap-3 text-sm">
          <p>{ask.body}</p>
          {action === "send" ? <TextField label="Agency or law firm" autoComplete="off" maxLength={200} value={agency} onChange={setAgency} /> : null}
          {action === "notice" ? (
            <>
              {hasGuarantor ? (
                <SelectField label="Who was told" value={sentTo} onChange={(v) => setSentTo(v === "guarantor" ? "guarantor" : "owner")}>
                  <option value="owner">The owner</option>
                  <option value="guarantor">The guarantor</option>
                </SelectField>
              ) : null}
              <SelectField label="How" value={how} onChange={(v) => setHow(v === "email" || v === "letter" ? v : "phone")}>
                <option value="phone">Phone</option>
                <option value="email">Email</option>
                <option value="letter">Letter</option>
              </SelectField>
              <TextField label="Day it was given" type="date" value={sentOn} onChange={setSentOn} />
            </>
          ) : null}
          <TextAreaField label="Note" hint="It goes in the case file. Never name a guest or write bank details." rows={3} maxLength={1000} value={note} onChange={setNote} />
        </div>
      }
      confirmLabel={ask.confirm}
      onConfirm={confirm}
      onCancel={onCancel}
    />
  );
}
