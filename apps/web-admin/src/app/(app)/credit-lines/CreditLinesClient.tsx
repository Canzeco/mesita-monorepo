"use client";

// Revisions › Approvals (MESITA-5409, MESITA-7407: places ask for a balance
// limit once they accepted the terms; Mesita approves or rejects it here).
//
// Requests: every one in one table, its state a column (RequestsTab.tsx). All
// places: every place with a Stripe account and its limit, what Mesita may do
// to each (AllPlacesTab.tsx), and Grant (GrantCard.tsx). Closures:
// ClosuresTab.tsx. A limit only grows: nothing here lowers or ends one.
//
// MESITA-7725: while the Mesita Capital door is on (data.special), Requests is two
// lists, Prepaid capacity and Mesita Capital, each with its own count and
// its own decisions, and Manage shows the place's advances
// (AdvancesPanel.tsx). Off, the page is the one it was.

import { useState } from "react";
import { Button, Chip, ChoicePill, EmptyState, Notice } from "@/components/admin-ui";
import { listCreditLines, type CreditLinesData } from "./actions";
import { AllPlacesTab } from "./AllPlacesTab";
import { ClosuresTab } from "./ClosuresTab";
import { SignalsTab } from "./SignalsTab";
import { GrantCard } from "./GrantCard";
import { RequestsTab } from "./RequestsTab";
import { KIND_NAME } from "./credit-lines-model";

/** A list's name with how many of its requests wait. */
const listTitle = (kind: "standard" | "special", waiting: number) =>
  waiting > 0 ? `${KIND_NAME[kind].title} · ${waiting} waiting` : KIND_NAME[kind].title;

export function CreditLinesClient({
  initial,
  loadError,
  initialTab,
}: {
  initial: CreditLinesData | null;
  loadError: string | null;
  initialTab: "requests" | "all" | "closures" | "signals";
}) {
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState(initialTab);
  const [done, setDone] = useState<string | null>(null);
  // The re-read after a change failed: the change saved, the list did not move.
  const [stale, setStale] = useState<string | null>(null);

  const changed = async (message: string) => {
    setDone(message);
    const next = await listCreditLines().catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    // A Mesita Capital half that could not be read keeps the one on screen, so the
    // Mesita Capital list and Grant's Kind never turn into Standard by a failed read.
    if (next.ok) setData((was) => (next.special_error && was ? { ...next, special: was.special, special_error: was.special_error } : next));
    const failed = !next.ok ? { what: "the list", error: next.error } : next.special_error ? { what: "Growth capacity", error: next.special_error } : null;
    setStale(failed ? `The change saved, but ${failed.what} could not be read again (${failed.error}). What you see may be out of date: reload the page.` : null);
  };

  if (!data) {
    return (
      <>
        <Notice>{`Couldn't load the requests: ${loadError ?? "unknown error"}`}</Notice>
        <EmptyState action={<Button tone="secondary" onClick={() => window.location.reload()}>Reload</Button>}>
          Nothing here can be decided until the list loads.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      {stale ? <Notice tone="warning">{stale}</Notice> : null}
      {data.special_error ? <Notice>{`Couldn't read Growth capacity: ${data.special_error}. Grant is off until it is read: reload the page.`}</Notice> : null}
      <div className="flex flex-wrap items-center gap-ds-sm">
        <ChoicePill active={tab === "requests"} onClick={() => setTab("requests")}>Requests</ChoicePill>
        <ChoicePill active={tab === "all"} onClick={() => setTab("all")}>All places</ChoicePill>
        <ChoicePill active={tab === "closures"} onClick={() => setTab("closures")}>Closures</ChoicePill>
        <ChoicePill active={tab === "signals"} onClick={() => setTab("signals")}>Signals</ChoicePill>
        {data.test_mode ? <Chip tone="warning">Test mode</Chip> : null}
      </div>
      {tab === "requests" && !data.special ? <RequestsTab lines={data.lines} changed={changed} /> : null}
      {tab === "requests" && data.special ? (
        <>
          <RequestsTab kind="standard" title={listTitle("standard", data.pending.count)} lines={data.lines} changed={changed} />
          <RequestsTab kind="special" title={listTitle("special", data.special.pending.count)} lines={data.special.lines} sold={data.special} changed={changed} />
        </>
      ) : null}
      {tab === "all" ? (
        <>
          <AllPlacesTab data={data} changed={changed} />
          <GrantCard places={data.places} changed={changed} special={!!data.special} specialUnknown={data.special_error !== null} />
        </>
      ) : null}
      {tab === "closures" ? <ClosuresTab /> : null}
      {tab === "signals" ? <SignalsTab /> : null}
    </>
  );
}
