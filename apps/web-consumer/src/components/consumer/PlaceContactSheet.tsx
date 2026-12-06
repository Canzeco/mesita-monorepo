"use client";

import { Fragment } from "react";
import type { LucideIcon } from "lucide-react";
import { Globe, MessageCircle, Phone } from "lucide-react";
import { Instagram } from "@/components/shared/instagram-icon";
import { PlaceSubpage } from "@/components/consumer/place-detail/PlaceSubpage";
import {
  RowDivider,
  SettingsGroup,
  SettingsLinkRow,
  type RowTint,
} from "@/components/consumer/me/settings-rows";
import type { PlaceDetail } from "@/lib/place-detail";
import { useT } from "@/i18n/useT";

type T = ReturnType<typeof useT>;

// Contact, a page at /place/<id>/contact (MESITA-4111). It was a sheet over
// the profile. Lists only the mediums this place actually exposes and reuses
// the Me-page row chrome so every contact list in the app reads the same.
//
// decision: Pato (MESITA-383) — exactly four channels: WhatsApp · Call ·
//   Instagram · Website (Email removed). tel: opens in place; the rest are
//   external.

type ContactRow = {
  key: string;
  Icon: LucideIcon;
  tint: RowTint;
  label: string;
  sub: string;
  href: string;
  external?: boolean;
};

// Pretty hostname for the website sub-line (drops protocol + www.).
function prettyHost(url: string, t: T): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return t("place.contact.websiteSub");
  }
}

// The sub-lines in the guest's language (MESITA-5822); the labels are the
// channels' own names and stay English.
function buildContactRows(place: PlaceDetail, t: T): ContactRow[] {
  const rows: ContactRow[] = [];
  const { whatsapp_url, instagram_url, website_url } = place.channels;

  if (whatsapp_url) {
    rows.push({
      key: "whatsapp",
      Icon: MessageCircle,
      tint: "muted",
      label: "WhatsApp",
      sub: t("place.contact.whatsappSub"),
      href: whatsapp_url,
      external: true,
    });
  }
  if (place.phone) {
    rows.push({
      key: "phone",
      Icon: Phone,
      tint: "muted",
      label: "Call",
      sub: place.phone,
      href: `tel:${place.phone.replace(/\s+/g, "")}`,
    });
  }
  if (instagram_url) {
    rows.push({
      key: "instagram",
      Icon: Instagram,
      tint: "instagram",
      label: "Instagram",
      sub: t("place.contact.instagramSub"),
      href: instagram_url,
      external: true,
    });
  }
  if (website_url) {
    rows.push({
      key: "website",
      Icon: Globe,
      tint: "muted",
      label: "Website",
      sub: prettyHost(website_url, t),
      href: website_url,
      external: true,
    });
  }
  return rows;
}

// Report was the last row here (MESITA-4550) until it left with the rest of
// guest feedback (MESITA-6254, Pato: "remove feedback from all the app").
export function PlaceContactPage({ place }: { place: PlaceDetail }) {
  const t = useT();
  const rows = buildContactRows(place, t);
  return (
    <PlaceSubpage title="Contact" placeName={place.name} placeId={place.id}>
      <div className="flex flex-col gap-3 px-4 py-2">
        {rows.length > 0 ? (
          <SettingsGroup flat>
            {rows.map((row, i) => (
              <Fragment key={row.key}>
                {i > 0 && <RowDivider />}
                <SettingsLinkRow
                  Icon={row.Icon}
                  tint={row.tint}
                  href={row.href}
                  label={row.label}
                  sub={row.sub}
                  external={row.external}
                />
              </Fragment>
            ))}
          </SettingsGroup>
        ) : (
          <p className="border-border bg-card text-muted-foreground type-body rounded-2xl border px-4 py-6 text-center">
            {t("place.contact.none")}
          </p>
        )}
      </div>
    </PlaceSubpage>
  );
}
