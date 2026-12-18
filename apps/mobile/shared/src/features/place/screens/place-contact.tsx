import { useQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { contactTiles } from "@/components/channel-marks";
import { ErrorState } from "@/components/error-state";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { getPlaceDetail } from "../api";
import { usePlaceLink } from "./place-link";
import i18n from "@/lib/i18n/config";
import { usePlaceT } from "@/lib/i18n/place-catalog";

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return i18n.t("place.label.visitWebsite");
  }
}

/** OpenTable's country sites: its links live on one of these, never on a
 *  look-alike that only contains the word. */
const OPENTABLE = [
  "opentable.com",
  "opentable.com.mx",
  "opentable.ca",
  "opentable.co.uk",
  "opentable.ie",
  "opentable.de",
  "opentable.es",
  "opentable.it",
  "opentable.nl",
  "opentable.jp",
  "opentable.com.au",
  "opentable.sg",
  "opentable.hk",
  "opentable.ae",
  "opentable.com.tw",
] as const;

/** SAFE LINKS ONLY (MESITA-5994): a row opens an https address and nothing
 *  else (no app scheme, no javascript:, no file:). A plain http address is
 *  opened as https, the same host. A row that names its service opens only
 *  that service's host, exactly or as a subdomain ("m.facebook.com" yes,
 *  "facebook.com.evil.io" and "notinstagram.com" no). Anything else hides
 *  the row. */
function safeLink(url: string, domains?: readonly string[], path?: (pathname: string) => boolean): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim().replace(/^http:\/\//i, "https://"));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (domains && !domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
  if (path && !path(parsed.pathname)) return null;
  return parsed.href;
}

/** The phone row's tel: link: the digits and a leading + alone. */
function telLink(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /\d{3,}/.test(digits) ? `tel:${digits}` : null;
}

/** One contact row. `mark` is the service's own icon in its own colours
 *  (MESITA-7404). */
type ContactRow = {
  key: string;
  mark: ReactNode;
  label: string;
  sub: string | null;
  url: string | null;
};

/** WhatsApp, Call, Instagram, Website (the web's four, in its order, with
 *  its sub-lines, MESITA-6373), then the phone's extra rows: Facebook,
 *  OpenTable, Uber Eats, Google Maps. Every row opens through the place's
 *  one link opener. */
export function PlaceContact({ id }: { id: string }) {
  const t = useT();
  const pt = usePlaceT();
  const openLink = usePlaceLink();
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const place = query.data;
  if (!place) return <Text role="body">{t("place.gone")}</Text>;
  const channels = place.channels;
  const openTable = place.reservations.opentable_url;
  const uberEats = place.reservations.uber_eats_url;
  const mapsUrl = place.reviews_maps.google_maps_url;
  const candidates: (ContactRow | null)[] = [
    channels.whatsapp_url ? { key: "wa", mark: contactTiles.whatsapp, label: "WhatsApp", sub: t("place.contact.whatsappSub"), url: safeLink(channels.whatsapp_url, ["wa.me", "whatsapp.com"]) } : null,
    place.phone ? { key: "phone", mark: contactTiles.call, label: t("place.label.call"), sub: place.phone, url: telLink(place.phone) } : null,
    channels.instagram_url ? { key: "ig", mark: contactTiles.instagram, label: "Instagram", sub: t("place.contact.instagramSub"), url: safeLink(channels.instagram_url, ["instagram.com"]) } : null,
    channels.website_url ? { key: "web", mark: contactTiles.website, label: pt("wordWebsite"), sub: hostOf(channels.website_url), url: safeLink(channels.website_url) } : null,
    channels.facebook_url ? { key: "fb", mark: contactTiles.facebook, label: "Facebook", sub: null, url: safeLink(channels.facebook_url, ["facebook.com", "fb.com", "fb.me"]) } : null,
    openTable ? { key: "ot", mark: contactTiles.openTable, label: "OpenTable", sub: null, url: safeLink(openTable, OPENTABLE, (p) => p.startsWith("/r/")) } : null,
    uberEats ? { key: "eats", mark: contactTiles.uberEats, label: "Uber Eats", sub: null, url: safeLink(uberEats, ["ubereats.com"], (p) => p.includes("/store/")) } : null,
    mapsUrl ? { key: "maps", mark: contactTiles.maps, label: "Google Maps", sub: null, url: safeLink(mapsUrl, ["google.com", "google.com.mx", "goo.gl"]) } : null,
  ];
  const rows = candidates.flatMap((row) => (row?.url ? [{ ...row, url: row.url }] : []));
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {rows.length ? (
        <SettingsGroup>
          {rows.map((row) => (
            <SettingsRow key={row.key} mark={row.mark} bare label={row.label} sub={row.sub ?? undefined} onPress={() => openLink(row.url)} />
          ))}
        </SettingsGroup>
      ) : (
        <View style={styles.none}>
          <Text role="body" tone="muted" style={styles.center}>{t("place.contact.none")}</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  // The web's empty card: bordered, rounded-2xl, 24pt tall padding.
  none: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, borderRadius: radius["2xl"], paddingHorizontal: space.lg, paddingVertical: space.xl },
  center: { textAlign: "center" },
});
