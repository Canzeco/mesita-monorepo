"use client";

import { GET_APP_HREF } from "@/components/guest/routes";
import { useLocale, useT } from "@/i18n/useT";
import type { GuarantorLink } from "@/lib/guarantor-link";

// A GUARANTOR'S LINK (MESITA-7125), read-only: who asks, what it means, the
// whole text, then the way into the app that signs it. A signed link keeps
// the text, the guarantor's copy, and never says who signed.

export function GuarantorLinkView({
  link,
  appLink,
}: {
  link: GuarantorLink;
  appLink: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  if (link.kind === "gone" || link.kind === "error") {
    return (
      <Frame>
        <p className="text-base" data-guarantor-state={link.kind}>
          {t(
            link.kind === "gone" ? "guest.guarantor.gone" : "guest.gift.failed",
          )}
        </p>
        {link.kind === "error" ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="border-border text-foreground rounded-ds-md self-start border px-5 py-3 text-[15px]/5 font-semibold"
          >
            {t("guest.gift.retry")}
          </button>
        ) : null}
      </Frame>
    );
  }
  const signed = link.kind === "signed";
  return (
    <Frame>
      <h1 className="text-xl font-semibold" data-guarantor-state={link.kind}>
        {signed && link.signedAt
          ? t("guest.guarantor.signed", {
              date: new Date(link.signedAt).toLocaleDateString(locale, {
                dateStyle: "long",
                timeZone: "America/Mexico_City",
              }),
            })
          : t(
              link.askedBy ? "guest.guarantor.asksBy" : "guest.guarantor.asks",
              { name: link.askedBy, place: link.placeName },
            )}
      </h1>
      {signed ? null : (
        <p className="text-[15px]/5">
          {t("guest.guarantor.means", { place: link.placeName })}
        </p>
      )}
      <div
        className="border-border border-t pt-4 text-[15px] leading-relaxed whitespace-pre-line"
        data-guarantor-text
      >
        {link.text}
      </div>
      {signed ? null : (
        <>
          <a
            href={GET_APP_HREF}
            className="bg-foreground text-background rounded-ds-md flex h-12 w-full items-center justify-center px-5 text-base font-semibold"
          >
            {t("guest.guarantor.get")}
          </a>
          <p className="text-muted-foreground text-center text-[15px]/5">
            {t("guest.guarantor.signing")} {t("guest.gift.after")}
          </p>
          {appLink ? (
            <a
              href={appLink}
              className="text-foreground text-center text-[15px]/5 font-medium underline underline-offset-4"
            >
              {t("guest.gift.openInApp")}
            </a>
          ) : null}
        </>
      )}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="guest-web bg-background flex flex-1 flex-col items-center px-4 py-10 lg:py-16"
      data-guarantor-link
    >
      <section className="border-border bg-card rounded-ds-md flex w-full max-w-2xl flex-col gap-4 border p-6">
        {children}
      </section>
    </div>
  );
}
