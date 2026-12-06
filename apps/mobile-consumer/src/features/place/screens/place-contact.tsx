import { useQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { InstagramChannelMark, WhatsAppChannelMark } from "@/components/channel-marks";
import { ErrorState } from "@/components/error-state";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";
import { openExternal } from "@/lib/open-external";

import { getPlaceDetail } from "../api";

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Visit website";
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

/** One contact row. `mark` is the service's own coloured mark (Share's rows). */
type ContactRow = {
  key: string;
  icon: "phone" | "globe" | "message" | "instagram" | "facebook" | "calendar" | "navigation" | "compass";
  mark?: ReactNode;
  label: string;
  sub: string | null;
  url: string | null;
};

/** WhatsApp, Call, Instagram, Website, then Report. */
export function PlaceContact({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const place = query.data;
  if (!place) return <Text role="body">{t("place.gone")}</Text>;
  const channels = place.channels;
  const openTable = place.reservations.opentable_url;
  const uberEats = place.reservations.uber_eats_url;
  const mapsUrl = place.reviews_maps.google_maps_url;
  const candidates: (ContactRow | null)[] = [
    place.phone ? { key: "phone", icon: "phone", label: "Phone", sub: place.phone, url: telLink(place.phone) } : null,
    channels.website_url ? { key: "web", icon: "globe", label: "Website", sub: hostOf(channels.website_url), url: safeLink(channels.website_url) } : null,
    channels.whatsapp_url ? { key: "wa", icon: "message", mark: <WhatsAppChannelMark />, label: "WhatsApp", sub: null, url: safeLink(channels.whatsapp_url, ["wa.me", "whatsapp.com"]) } : null,
    channels.instagram_url ? { key: "ig", icon: "instagram", mark: <InstagramChannelMark />, label: "Instagram", sub: null, url: safeLink(channels.instagram_url, ["instagram.com"]) } : null,
    channels.facebook_url ? { key: "fb", icon: "facebook", label: "Facebook", sub: null, url: safeLink(channels.facebook_url, ["facebook.com", "fb.com", "fb.me"]) } : null,
    openTable ? { key: "ot", icon: "calendar", label: "OpenTable", sub: null, url: safeLink(openTable, OPENTABLE, (p) => p.startsWith("/r/")) } : null,
    uberEats ? { key: "eats", icon: "navigation", label: "Uber Eats", sub: null, url: safeLink(uberEats, ["ubereats.com"], (p) => p.includes("/store/")) } : null,
    mapsUrl ? { key: "maps", icon: "compass", label: "Google Maps", sub: null, url: safeLink(mapsUrl, ["google.com", "google.com.mx", "goo.gl"]) } : null,
  ];
  const rows = candidates.flatMap((row) => (row?.url ? [{ ...row, url: row.url }] : []));
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {rows.length ? (
        <SettingsGroup>
          {rows.map((row) => (
            <SettingsRow key={row.key} icon={row.icon} mark={row.mark} label={row.label} sub={row.sub ?? undefined} onPress={() => void openExternal(row.url)} />
          ))}
        </SettingsGroup>
      ) : (
        <Text role="body" tone="muted">{t("place.contact.none")}</Text>
      )}
      <SettingsGroup>
        <SettingsRow icon="message" label="Report" sub={t("place.reportSub")} onPress={() => router.push({ pathname: "/place/[id]/report", params: { id } })} />
      </SettingsGroup>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
});
