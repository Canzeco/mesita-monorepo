import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { WALLET_KEY } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { GIFT_REFUSAL, takeBackGift } from "../gift";
import type { GiftLine } from "../wallet-lines";
import type { TicketRow } from "../ticket-rows";

/** The ticket rows that Tickets and Reservations draw (MESITA-6959), straight on
 *  the white page, a hairline between two (Pato, MESITA-7141): what is under way, then the rest, under Tickets' words (Now and
 *  Earlier); Reservations says them with its tabs. `rows` come in order. */
export function TicketList({ rows, groups, onOpen }: { rows: TicketRow[]; groups?: { open: string; over: string }; onOpen: (row: TicketRow) => void }) {
  const under = rows.filter((row) => row.open);
  const earlier = rows.filter((row) => !row.open);
  return (
    <View style={styles.box}>
      {groups && under.length > 0 ? <Text role="label" tone="muted" accessibilityRole="header" style={styles.when}>{groups.open}</Text> : null}
      {under.map((row, i) => (
        <Row key={row.key} row={row} first={i === 0} onOpen={() => onOpen(row)} />
      ))}
      {groups && earlier.length > 0 ? <Text role="label" tone="muted" accessibilityRole="header" style={styles.when}>{groups.over}</Text> : null}
      {earlier.map((row, i) => (
        <Row key={row.key} row={row} first={i === 0} onOpen={() => onOpen(row)} />
      ))}
    </View>
  );
}

/** The list while it reads: its own rows, in grey. */
export function TicketListWait() {
  return (
    <View style={[styles.box, styles.wait]}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.open}>
          <Skeleton style={styles.photo} />
          <View style={[styles.words, styles.waitWords]}>
            <Skeleton style={styles.waitTitle} />
            <Skeleton style={styles.waitLine} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** One ticket: the place's photo, its name over one fact, the amount
 *  over its one status box. A waiting gift the guest sent keeps its Take back
 *  (MESITA-4324) under it, beside the row's button and never inside it. */
function Row({ row, first, onOpen }: { row: TicketRow; first: boolean; onOpen: () => void }) {
  const t = useT();
  const gift = row.kind === "gifts" ? (row.from as GiftLine) : null;
  return (
    <View style={[styles.row, first && styles.first]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[row.what, row.title, row.detail, row.amount, row.status?.label, row.asks && t("tickets.answer")].filter(Boolean).join(", ")}
        onPress={onOpen}
        style={({ pressed }) => [styles.open, pressed && pressedStyle]}
      >
        {row.photo ? <Image source={{ uri: row.photo }} style={styles.photo} contentFit="cover" /> : <View style={styles.photo}><Icon name="store" size={24} strokeWidth={1.75} color={colors.muted} /></View>}
        <View style={styles.words}>
          <Text role="strong" numberOfLines={1}>{row.title}</Text>
          <Text role="small" tone="muted" numberOfLines={2}>{row.detail}</Text>
        </View>
        <View style={styles.side}>
          {row.amount ? <Text role="payLine" numberOfLines={1}>{row.amount}</Text> : null}
          <View style={styles.state}>
            {row.asks ? <Text role="label">{t("tickets.answer")}</Text> : null}
            {row.status ? <StatusBox status={row.status} /> : null}
          </View>
        </View>
      </Pressable>
      {gift?.takeBack ? <TakeBack row={gift} /> : null}
    </View>
  );
}

function TakeBack({ row }: { row: GiftLine }) {
  const t = useT();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const takeBack = () => {
    Alert.alert(t("tickets.gift.takeBackAmount", { amount: row.amount }), t("tickets.gift.takeBackBody", { place: row.place }), [
      { text: t("tickets.label.keepItOpen"), style: "cancel" },
      {
        text: t("tickets.label.takeItBack"),
        onPress: () => {
          setBusy(true);
          void takeBackGift(row.id)
            .then((back) => toast(t("pay.send.backInBalance", { amount: moneyLabel(back.amountCents, back.currency) })))
            .catch((err: unknown) => {
              const code = err instanceof EdgeError ? err.code : "";
              toast(t(GIFT_REFUSAL[code] ?? "pay.send.takeBackFailed"));
            })
            .finally(() => {
              setBusy(false);
              void client.invalidateQueries({ queryKey: WALLET_KEY });
            });
        },
      },
    ]);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("tickets.label.takeBack", { amount: row.amount })}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={takeBack}
      style={({ pressed }) => [styles.takeBack, pressed && pressedStyle]}
    >
      <Text role="label">{t("tickets.label.takeBack2")}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { paddingHorizontal: space.lg },
  when: { paddingTop: space.lg, paddingBottom: space.xs },
  row: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: space.md, gap: space.md },
  wait: { paddingTop: space.xl, gap: space.xl },
  waitWords: { gap: space.sm },
  waitTitle: { height: 16, width: "60%", borderRadius: radius.md },
  waitLine: { height: 12, width: "40%", borderRadius: radius.md },
  first: { borderTopWidth: 0 },
  open: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md },
  photo: { width: 64, height: 64, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  words: { flex: 1, minWidth: 0, gap: 2 },
  side: { alignItems: "flex-end", gap: space.xs, maxWidth: "50%" },
  state: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: space.xs },
  takeBack: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
});
