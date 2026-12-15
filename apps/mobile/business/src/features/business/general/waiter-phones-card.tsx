import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Share, StyleSheet, useWindowDimensions, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { TwoTapButton } from "@/components/two-tap-button";
import { useSession } from "@/features/auth";
import { businessColors as colors, radius, space } from "@/theme";

import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard, SettingsRow } from "../components/settings-card";
import type { BusinessT } from "../access/words";
import { attempt } from "../payments/rules";
import { getWaiterPhones, removeWaiterPhone, startWaiterPairing, type WaiterPhone } from "./api";

// WAITER PHONES (web-business general/WaiterPhonesCard, MESITA-6780): the
// phones that may scan guests' QR and take their payments. One row per
// phone (its label, when it was paired and last used); the owner (and
// staff) remove one (two taps; it is signed out at once) and pair one:
// Pair a phone shows a one-time QR of the pairing link (good 15 minutes,
// one phone) with Share for the link. While the QR is open the list is read
// every 3 s, and a new phone closes it with "Paired". Editors see the list
// only. The server enforces every rule.

/** The refusals this card explains in the owner's language (the web's `general.waiterPhonesErr_<code>`). */
const CODES = new Set(["owner_only", "too_many", "not_found"]);

function day(iso: string, lng: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(lng, { day: "numeric", month: "short", year: "numeric" });
}

export function WaiterPhonesCard({ placeId, lng, t }: { placeId: string; lng: string; t: BusinessT }) {
  const { guestId } = useSession();
  const [pair, setPair] = useState<{ url: string; expiresAt: string } | null>(null);
  const key = ["business", "waiter-phones", guestId, placeId];
  const read = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getWaiterPhones(placeId, signal),
    refetchInterval: pair ? 3000 : false,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const { width } = useWindowDimensions();
  const size = Math.min(240, width - 128);

  const phones: WaiterPhone[] = read.data?.phones ?? [];
  const manage = read.data?.manage === true;

  // A phone the list did not hold when the QR opened is the one just paired.
  useEffect(() => {
    if (!pair || !read.data || !known.current) return;
    if (read.data.phones.some((p) => !known.current?.has(p.id))) {
      setPair(null);
      known.current = null;
      setPaired(true);
    }
  }, [pair, read.data]);

  async function run(k: string, fn: () => Promise<void>): Promise<boolean> {
    setBusy(k);
    setError(null);
    const r = await attempt(fn());
    setBusy(null);
    if (!r.ok) {
      setError(r.code && CODES.has(r.code) ? t(`general.waiterPhonesErr_${r.code}`) : r.error || t("general.waiterPhonesErr"));
      return false;
    }
    return true;
  }

  const start = () =>
    void run("pair", async () => {
      const link = await startWaiterPairing(placeId);
      known.current = new Set(phones.map((p) => p.id));
      setPaired(false);
      setPair(link);
    });

  const done = () => {
    setPair(null);
    known.current = null;
    void read.refetch();
  };

  const share = () => {
    if (pair) void Share.share({ message: pair.url }).catch(() => undefined);
  };

  return (
    <PlainCard title="Waiter phones" sub={t("general.waiterPhonesSub")}>
      {read.isPending ? (
        <FreeRow>
          <Skeleton style={styles.bone} />
        </FreeRow>
      ) : !read.data ? (
        <FreeRow style={styles.gap}>
          <Text role="small">{t("general.waiterPhonesLoadFailed")}</Text>
          <Text role="small" tone="muted">
            {read.error instanceof Error ? read.error.message : ""}
          </Text>
          <View style={styles.start}>
            <Pill label="Try again" onPress={() => void read.refetch()} />
          </View>
        </FreeRow>
      ) : (
        <>
          {phones.length === 0 ? (
            <FreeRow>
              <Text role="small" tone="muted">
                {t("general.waiterPhonesNone")}
              </Text>
            </FreeRow>
          ) : (
            phones.map((p) => (
              <FreeRow key={p.id} style={styles.phone}>
                <View style={styles.flex}>
                  <Text role="label">{p.label}</Text>
                  <Text role="small" tone="muted">
                    {t("general.waiterPhonesRow", {
                      paired: day(p.paired_at, lng),
                      used: p.last_seen_at ? day(p.last_seen_at, lng) : t("general.waiterPhonesNever"),
                    })}
                  </Text>
                </View>
                {manage ? (
                  <View style={styles.actions}>
                    <TwoTapButton
                      label="Remove"
                      danger
                      busy={busy === `rm:${p.id}`}
                      disabled={busy !== null}
                      onConfirm={() =>
                        void run(`rm:${p.id}`, async () => {
                          await removeWaiterPhone(placeId, p.id);
                          await read.refetch();
                        })
                      }
                    />
                  </View>
                ) : null}
              </FreeRow>
            ))
          )}
          {manage ? (
            <SettingsRow label="New phone" action={pair ? null : <Pill label={busy === "pair" ? "Starting…" : "Pair a phone"} disabled={busy !== null} onPress={start} />}>
              {pair ? (
                <View style={styles.pair}>
                  <View style={styles.qr} accessible accessibilityRole="image" accessibilityLabel="Pairing QR for a waiter phone">
                    <QRCode value={pair.url} size={size} color={colors.ink} backgroundColor={colors.paper} />
                  </View>
                  <Text role="small" tone="muted">
                    {t("general.waiterPhonesScan")}
                  </Text>
                  <View style={styles.buttons}>
                    <Pill label="Share link" hint="Share the pairing link" onPress={share} />
                    <Pill primary label="Done" onPress={done} />
                  </View>
                </View>
              ) : paired ? (
                <View style={styles.start}>
                  <StatusBox status={{ label: "Paired", tone: "green" }} />
                </View>
              ) : (
                <Text role="small" tone="muted">
                  {t("general.waiterPhonesOpenQr")}
                </Text>
              )}
            </SettingsRow>
          ) : null}
        </>
      )}
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  bone: { height: 56, borderRadius: radius.xl },
  gap: { gap: space.sm },
  start: { flexDirection: "row", marginTop: 2 },
  phone: { gap: space.sm },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  pair: { gap: space.md, marginTop: space.xs },
  qr: { alignSelf: "center", padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
