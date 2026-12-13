"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppDownload } from "@/components/guest/AppDownload";
import { useT } from "@/i18n/useT";
import { displayReferralCode, keepLinkCode } from "@/lib/referral-code";

// A REFERRALS LINK ON THE WEB (MESITA-6283): the code, Copy code, and the
// same link in the app for a phone that has it, above the /app page. A link
// with no code a person could type shows the /app page alone.
export function ReferralCodeView({ code, appLink }: { code: string | null; appLink: string | null }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  // Kept in this browser: a place created here later finds the code applied (MESITA-6809).
  useEffect(() => {
    if (code) keepLinkCode(code);
  }, [code]);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  if (!code) return <AppDownload />;

  // Copied as stored, no dash: the app's field takes it as typed.
  const copy = () =>
    void navigator.clipboard?.writeText(code).then(
      () => setCopied(true),
      () => undefined,
    );

  return (
    <div className="flex flex-1 flex-col" data-referral>
      <div className="guest-web bg-background flex flex-col items-center px-4 pt-10 lg:pt-16">
        <section className="border-border bg-card flex w-full max-w-md flex-col items-center gap-4 rounded-panel border p-6 text-center">
          <h1 className="text-lg font-semibold">{t("guest.referral.title")}</h1>
          <p className="text-2xl font-semibold tracking-[0.08em] select-all" data-referral-code>
            {displayReferralCode(code)}
          </p>
          <p className="text-muted-foreground text-sm">{t("guest.referral.body")}</p>
          <button
            type="button"
            onClick={copy}
            className="bg-foreground text-background flex h-12 w-full items-center justify-center rounded-xl px-5 text-base font-semibold"
            data-referral-copy
          >
            {copied ? t("guest.referral.copied") : t("guest.referral.copy")}
          </button>
          {/* The code works on mesita.ai too (MESITA-6759): Create with it typed. */}
          <Link
            href={`/create?code=${encodeURIComponent(code)}`}
            className="border-border text-foreground flex h-12 w-full items-center justify-center rounded-xl border px-5 text-base font-semibold"
            data-referral-create
          >
            {t("guest.referral.create")}
          </Link>
          {appLink ? (
            <a href={appLink} className="text-foreground text-sm font-medium underline underline-offset-4">
              {t("guest.referral.open")}
            </a>
          ) : null}
        </section>
      </div>
      <AppDownload embedded />
    </div>
  );
}
