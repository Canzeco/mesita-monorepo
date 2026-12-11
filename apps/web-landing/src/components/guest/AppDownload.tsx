"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { BUSINESS_URL, SERVICE_URL } from "@/components/landing/urls";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { BrandHeader } from "./BrandHeader";
import { AppQr } from "./AppQr";
import { routeHref } from "./routes";

// /app, EVERY MESITA APP (MESITA-6485, Pato 2026-12-09: "in the app page you
// mention all the links for the app both consumer and for businesses"): the
// menu's App tab and the one address the QR points at.
//
//   The Mesita apps
//   FOR GUESTS    Mesita for iPhone · Mesita for Android        (Soon)
//   FOR PLACES    Mesita Business · Mesita Service · Add your place
//   MESITA        About Mesita · Terms · Privacy
//
// Until a store address is set (lib/app-stores.ts, MESITA-6620; Pato sets
// it on launch day, MESITA-6443) a guest row says Soon and links nothing. Set,
// that row links its store and its line names it in plain text ("Download on
// the App Store", "Get it on Google Play"); the official badge files come on
// launch day. From md the QR sits beside the list, for a phone to scan.

type Row = {
  title: string;
  line?: string;
  href?: string;
  external?: boolean;
  soon?: string;
};

function RowLink({ row, first }: { row: Row; first: boolean }) {
  const inner: ReactNode = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{row.title}</span>
        {row.line ? (
          <span className="text-muted-foreground text-sm">{row.line}</span>
        ) : null}
      </span>
      {row.soon ? (
        <span className="text-muted-foreground text-sm whitespace-nowrap">
          {row.soon}
        </span>
      ) : (
        <ChevronRight
          className="text-muted-foreground h-4 w-4 shrink-0"
          aria-hidden
        />
      )}
    </>
  );
  const className = `flex min-h-15 items-center gap-3 px-4 py-2.5 ${first ? "" : "border-border border-t"}`;
  if (!row.href) {
    return (
      <span
        role="link"
        aria-disabled="true"
        className={className}
        data-store-button
      >
        {inner}
      </span>
    );
  }
  if (row.external) {
    return (
      <a href={row.href} className={`${className} hover:bg-fill transition`}>
        {inner}
      </a>
    );
  }
  return (
    <Link href={row.href} className={`${className} hover:bg-fill transition`}>
      {inner}
    </Link>
  );
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-muted-foreground text-[13px] font-semibold tracking-wide uppercase">
        {title}
      </h2>
      <div className="border-border bg-card overflow-hidden rounded-2xl border">
        {rows.map((r, i) => (
          <RowLink key={r.title} row={r} first={i === 0} />
        ))}
      </div>
    </section>
  );
}

export function AppDownload() {
  const t = useT();
  const soon = t("guest.apps.soon");
  return (
    <div
      className="guest-web bg-background flex flex-1 flex-col"
      data-guest-app
    >
      <BrandHeader className="md:hidden" />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-5 md:flex-row md:items-start md:gap-10 md:px-6 md:py-12">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <h1 className="text-[28px] leading-[34px] font-bold tracking-[-0.02em]">
            {t("guest.apps.title")}
          </h1>
          <Group
            title={t("guest.apps.guests")}
            rows={[
              APP_STORE_URL
                ? {
                    title: t("guest.apps.iphone"),
                    line: t("guest.apps.appStore"),
                    href: APP_STORE_URL,
                    external: true,
                  }
                : {
                    title: t("guest.apps.iphone"),
                    line: t("guest.apps.iphoneLine"),
                    soon,
                  },
              PLAY_STORE_URL
                ? {
                    title: t("guest.apps.android"),
                    line: t("guest.apps.playStore"),
                    href: PLAY_STORE_URL,
                    external: true,
                  }
                : {
                    title: t("guest.apps.android"),
                    line: t("guest.apps.androidLine"),
                    soon,
                  },
            ]}
          />
          <Group
            title={t("guest.apps.places")}
            rows={[
              {
                title: t("guest.apps.business"),
                line: t("guest.apps.businessLine"),
                href: BUSINESS_URL,
                external: true,
              },
              {
                title: t("guest.apps.service"),
                line: t("guest.apps.serviceLine"),
                href: SERVICE_URL,
                external: true,
              },
              {
                title: t("guest.apps.addPlace"),
                line: t("guest.apps.addPlaceLine"),
                href: BUSINESS_URL,
                external: true,
              },
            ]}
          />
          <Group
            title={t("guest.apps.mesita")}
            rows={[
              {
                title: t("guest.apps.about"),
                line: t("guest.apps.aboutLine"),
                href: routeHref("business"),
              },
              { title: t("guest.apps.terms"), href: "/terms" },
              { title: t("guest.apps.privacy"), href: "/privacy" },
            ]}
          />
        </div>
        <aside className="border-border bg-card hidden w-64 shrink-0 flex-col items-center gap-3 rounded-2xl border p-5 text-center md:flex">
          <AppQr />
          <p className="text-muted-foreground text-sm">
            {t("guest.apps.scan")}
          </p>
        </aside>
      </div>
    </div>
  );
}
