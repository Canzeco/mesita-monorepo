"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Spinner } from "@/components/shared";
import { isNotPartner, isPartnersOff } from "@/lib/api/partners";
import { PARTNERS_CONSOLE, type PartnersEntry } from "@/lib/routes/map";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { usePartnersLanguage } from "./partners-language";

// THE CONSOLE'S FRAME (MESITA-5788, Genesis I4): the title, the program in
// one line, and the four entries (Stripe, Code, Purchases, Payouts) as one
// row of tabs, the open one lit. Four and no fifth: the row is
// PARTNERS_CONSOLE (lib/routes/map.ts), one page each under this folder.

export const CARD = "rounded-2xl border border-border bg-card p-5";

const ENTRY_KEY: Record<PartnersEntry, string> = {
  stripe: "partners.navStripe",
  code: "partners.navCode",
  purchases: "partners.navPurchases",
  payouts: "partners.navPayouts",
};

export function PartnersFrame({ entry, children }: { entry: PartnersEntry; children: React.ReactNode }) {
  usePartnersLanguage();
  const t = useT();
  return (
    <main className="bg-background flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-8 pb-10">
      <h1 className="text-foreground text-[2rem] leading-tight font-semibold tracking-[-0.02em]">{t("partners.title")}</h1>
      <p className="text-muted-foreground mt-1 text-base leading-snug">{t("partners.program")}</p>
      <nav aria-label={t("partners.title")} className="bg-muted mt-5 grid grid-cols-4 gap-1 rounded-full p-1">
        {PARTNERS_CONSOLE.map((e) => (
          <Link
            key={e.id}
            href={e.path}
            aria-current={e.id === entry ? "page" : undefined}
            className={cn(
              "flex h-9 items-center justify-center truncate rounded-full px-1 text-xs font-semibold",
              e.id === entry ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {t(ENTRY_KEY[e.id])}
          </Link>
        ))}
      </nav>
      <div className="mt-5 flex flex-col gap-4">{children}</div>
    </main>
  );
}

/** One screen's read: loading, the program off ("Coming soon"), not a
 *  partner yet (Stripe not connected: the screen shows its empty list and
 *  NeedsStripe), failed (Try again), or its data. */
export type ConsoleRead<T> =
  | { kind: "loading" }
  | { kind: "off" }
  | { kind: "not_partner" }
  | { kind: "failed" }
  | { kind: "ready"; data: T };

/** Runs `read` once on mount and again on retry(). `read` must be stable. */
export function useConsoleRead<T>(read: () => Promise<T>) {
  const [state, setState] = useState<ConsoleRead<T>>({ kind: "loading" });
  // Bumped by Try again: each value is one read.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    read().then(
      (data) => live && setState({ kind: "ready", data }),
      (err) =>
        live && setState({ kind: isPartnersOff(err) ? "off" : isNotPartner(err) ? "not_partner" : "failed" }),
    );
    return () => {
      live = false;
    };
  }, [read, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, setState, retry };
}

/** What a screen shows until its data is ready. */
export function ConsoleReadState({ state, retry }: { state: ConsoleRead<unknown>; retry: () => void }) {
  const t = useT();
  if (state.kind === "loading") {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }
  if (state.kind === "off") {
    return (
      <section className={CARD}>
        <h2 className="text-foreground text-lg font-semibold">{t("partners.comingSoon")}</h2>
        <p className="text-muted-foreground mt-1 text-sm">{t("partners.comingSoonBody")}</p>
      </section>
    );
  }
  if (state.kind === "failed") {
    return (
      <section className={CARD}>
        <p className="text-foreground text-sm">{t("partners.loadFailed")}</p>
        <button
          type="button"
          onClick={retry}
          className="bg-foreground text-background mt-4 h-11 rounded-full px-5 text-sm font-semibold"
        >
          {t("partners.tryAgain")}
        </button>
      </section>
    );
  }
  return null;
}

/** Not a partner yet: Stripe comes first, on the Stripe entry. */
export function NeedsStripe() {
  const t = useT();
  return (
    <section className={CARD}>
      <p className="text-foreground text-sm">{t("partners.needsStripe")}</p>
      <Link
        href="/"
        className="bg-foreground text-background mt-4 inline-flex h-12 w-full items-center justify-center rounded-full text-base font-semibold"
      >
        {t("partners.connect")}
      </Link>
    </section>
  );
}

/** Stripe's test mode: the amounts below are Stripe test payments. */
export function TestModeNote({ on }: { on: boolean }) {
  const t = useT();
  if (!on) return null;
  return (
    <p className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-800">{t("partners.testMode")}</p>
  );
}
