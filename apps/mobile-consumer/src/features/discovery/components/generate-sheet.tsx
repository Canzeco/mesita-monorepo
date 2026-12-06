import { Image } from "expo-image";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { ADD_CLOSED_LINE, createPlace, useAddPaid } from "@/features/place";
import { colors, radius, space } from "@/theme";

import { previewGooglePlace } from "../api";
import { useT } from "@/lib/i18n/useT";

export type GenerateTarget = { gid: string; name: string; address: string | null };

/** Confirm, then create, then open the place. A refusal keeps the place and turns Generate off. */
export function GenerateSheet({
  target,
  onClose,
  onOpen,
}: {
  target: GenerateTarget | null;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const preview = useQuery({
    queryKey: ["place-preview", target?.gid],
    enabled: target !== null,
    queryFn: ({ signal }) => previewGooglePlace(target?.gid ?? "", signal),
  });
  const [openingId, setOpeningId] = useState<string | null>(null);
  // Adding a new place is paid: the app cannot add it, and points nowhere else (MESITA-5885).
  const paid = useAddPaid();
  const [refused402, setRefused402] = useState(false);
  const create = useMutation({
    mutationFn: (gid: string) => createPlace(gid),
    onSuccess: (place) => {
      if (place.kind === "opened") setOpeningId(place.id);
      else setRefused402(true);
    },
  });
  // A new sheet starts from the pricing again, not from the last place's 402,
  // failed add or opening.
  const [shownGid, setShownGid] = useState(target?.gid);
  if (shownGid !== target?.gid) {
    setShownGid(target?.gid);
    setRefused402(false);
    setOpeningId(null);
  }
  // The add's state is this place's only: another place's failed or
  // running add never shows here.
  const mine = create.variables === target?.gid;
  const adding = mine && create.isPending;
  const failed = mine && create.isError;
  const closed = paid || refused402;
  // The sheet closes, then the place opens: once, whatever re-renders the
  // parent in between (onOpen is read at the moment, never a dependency).
  const openAdded = useEffectEvent((id: string) => {
    setOpeningId(null);
    onClose();
    onOpen(id);
  });
  useEffect(() => {
    if (!openingId) return;
    const id = setTimeout(() => openAdded(openingId), 400);
    return () => clearTimeout(id);
  }, [openingId]);
  const facts = preview.data;
  const refused = facts !== undefined && !facts.canAdd;
  const name = facts?.name || target?.name || "";
  const address = facts?.address || target?.address;
  const title = openingId
    ? t("search.generate.openingProfile")
    : adding
      ? t("search.generate.adding")
      : failed
        ? t("search.generate.failedTitle")
        : refused
          ? t("search.generate.refusedTitle")
          : closed
            ? t("search.generate.notYetTitle")
            : t("search.generate.addThis");
  const body = failed
    ? t("bookings.calendar.tryAgainLine")
    : refused
      ? facts?.message || t("search.generate.refusedTitle")
      : closed
        ? t(ADD_CLOSED_LINE)
        : t("search.generate.fromGoogle");
  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={() => { if (!adding) onClose(); }}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          {facts?.photoUrl ? <Image source={facts.photoUrl} style={styles.photo} contentFit="cover" /> : <Icon strokeWidth={2.25} name="sparkles" size={28} />}
          <Text role="title" style={styles.center}>{title}</Text>
          <Text role="small" tone="muted" style={styles.center}>{body}</Text>
          {facts?.canAdd && facts.message ? <Text role="caption" style={styles.center}>{facts.message}</Text> : null}
          <View style={styles.place}>
            <Icon strokeWidth={2.25} name="map-pin" size={20} color={colors.muted} />
            <View style={styles.words}>
              <Text role="strong" numberOfLines={1}>{name}</Text>
              {facts?.category || facts?.rating ? (
                <Text role="caption" tone="muted" numberOfLines={1}>
                  {`${facts.category ?? ""}${facts.category && facts.rating ? " · " : ""}${facts.rating ? facts.rating.toFixed(1) : ""}`}
                </Text>
              ) : null}
              {address ? <Text role="caption" tone="muted" numberOfLines={2}>{address}</Text> : null}
            </View>
          </View>
          {/* What adding buys (MESITA-5258, the web's GeneratePlaceDialog). */}
          {!failed && !refused && !closed && !adding && !openingId ? (
            <View style={styles.perks}>
              {/* No network names (MESITA-5265: "more subtle … an AI generates your profile"). */}
              <Perk icon="sparkles" title={t("search.generate.perkAiTitle")} line={t("search.generate.perkAiLine")} />
              <Perk icon="camera" title={t("search.generate.perkPhotosTitle")} line={t("search.generate.perkPhotosLine")} />
              <Perk icon="users" title={t("search.generate.perkSeenTitle")} line={t("search.generate.perkSeenLine")} />
            </View>
          ) : null}
          {adding || openingId ? null : (
            <View style={styles.stack}>
              {closed ? null : (
                <Pressable
                  accessibilityRole="button"
                  disabled={refused}
                  onPress={() => { if (target) create.mutate(target.gid); }}
                  style={[styles.go, refused && styles.off]}
                >
                  <Text role="strong" tone="onInk">{failed ? "Try again" : "Add"}</Text>
                </Pressable>
              )}
              {/* One strong button, Cancel a quiet word under it (MESITA-5258). */}
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}>
                <Text role="strong" tone="muted">Cancel</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, alignItems: "center", justifyContent: "center", padding: space.lg },
  card: { width: "100%", borderRadius: radius["2xl"], backgroundColor: colors.paper, padding: space.lg, gap: space.sm, alignItems: "center" },
  photo: { width: "100%", height: 140, borderRadius: radius.xl },
  center: { textAlign: "center" },
  place: { alignSelf: "stretch", flexDirection: "row", gap: space.sm, backgroundColor: colors.fill, borderRadius: radius.xl, padding: space.md },
  words: { flex: 1, gap: 2 },
  stack: { alignSelf: "stretch", gap: 4, marginTop: space.sm },
  cancel: { minHeight: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
  go: { minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  perks: { alignSelf: "stretch", gap: 12, marginTop: space.sm },
  perk: { flexDirection: "row", alignItems: "center", gap: 12 },
  mark: { width: 24, height: 24, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.4 },
});

/** One line of what adding buys: the network's mark, its name, one fact. */
function Perk({ icon, title, line }: { icon: "sparkles" | "camera" | "users"; title: string; line: string }) {
  return (
    <View style={styles.perk}>
      <View style={styles.mark}>
        <Icon strokeWidth={2.25} name={icon} size={14} color={colors.paper} />
      </View>
      <View style={styles.words}>
        <Text role="strong">{title}</Text>
        <Text role="caption" tone="muted">{line}</Text>
      </View>
    </View>
  );
}
