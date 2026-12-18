"use client";

import { useState } from "react";
import { Clock, CreditCard } from "lucide-react";
import { Button, Notice, SectionCard } from "@/components/admin-ui";
import { buildVisitingHours, registerPayDomains } from "./actions";

// Database › Jobs (MESITA-7329): two one-off jobs that needed a terminal.
// Each calls the admin function that already did the work; both are safe to
// press again.

// The function handles accounts for 100 seconds a call; this is the ceiling
// on the calls one press makes.
const MAX_DOMAIN_PASSES = 30;

type Said = { tone: "success" | "warning" | "error"; text: string } | null;

function PayDomainsCard() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  async function run() {
    setBusy(true);
    setSaid(null);
    let after: string | null = null;
    let accounts = 0;
    let failed = 0;
    let live = false;
    for (let pass = 0; pass < MAX_DOMAIN_PASSES; pass += 1) {
      const r = await registerPayDomains(after);
      if (!r.ok) {
        setSaid({ tone: "error", text: `Stopped after ${accounts} accounts: ${r.error}` });
        setBusy(false);
        return;
      }
      accounts += r.slice.accounts;
      failed += r.slice.failed;
      live = r.slice.livemode;
      if (r.slice.done || !r.slice.nextAfter) {
        const mode = live ? "live" : "test";
        setSaid(
          failed > 0
            ? { tone: "warning", text: `${accounts} accounts checked in ${mode} mode; ${failed} are not registered for both. Press again to retry them.` }
            : { tone: "success", text: `${accounts} accounts registered for Apple Pay and Google Pay in ${mode} mode.` },
        );
        setBusy(false);
        return;
      }
      after = r.slice.nextAfter;
    }
    setSaid({ tone: "warning", text: `${accounts} accounts done and more remain. Press again to continue.` });
    setBusy(false);
  }
  return (
    <SectionCard
      icon={<CreditCard />}
      title="Apple Pay and Google Pay domains"
      subtitle="Registers mesita.ai on every place account that can charge, in the payments mode now set. Run it again when payments go live."
    >
      <div className="mt-4 flex flex-col gap-3">
        <Button tone="secondary" pending={busy} onClick={run} className="w-full sm:w-auto sm:self-start">
          Register domains
        </Button>
        {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
      </div>
    </SectionCard>
  );
}

function VisitingHoursCard() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  async function run() {
    setBusy(true);
    setSaid(null);
    const r = await buildVisitingHours();
    setBusy(false);
    if (!r.ok) {
      setSaid({ tone: "error", text: r.error });
      return;
    }
    const b = r.batch;
    const built = b.google + b.model;
    setSaid({
      tone: b.failed > 0 ? "warning" : "success",
      text:
        `Built ${built} (${b.google} from Google, ${b.model} estimated)` +
        (b.failed > 0 ? `, ${b.failed} failed` : "") +
        (b.none > 0 ? `, ${b.none} had nothing to build from` : "") +
        `. ${b.remaining} places still have none.`,
    });
  }
  return (
    <SectionCard
      icon={<Clock />}
      title="Visiting hours"
      subtitle="Builds Visiting hours for 20 ready places that have none. Each is one Google Maps run on Apify, about US$0.006."
    >
      <div className="mt-4 flex flex-col gap-3">
        <Button tone="secondary" pending={busy} onClick={run} className="w-full sm:w-auto sm:self-start">
          Build 20
        </Button>
        {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
      </div>
    </SectionCard>
  );
}

export function JobsCards() {
  return (
    <section aria-labelledby="db-jobs" className="flex flex-col gap-3">
      <h2 id="db-jobs" className="type-eyebrow text-muted-foreground">
        Jobs
      </h2>
      <div className="grid gap-4 md:grid-cols-2">
        <PayDomainsCard />
        <VisitingHoursCard />
      </div>
    </section>
  );
}
