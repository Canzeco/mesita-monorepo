import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { colors, radius, space } from "@/theme";

import { claimHref, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { rememberPlace, useLastPlace } from "../access/side";
import { useBusinessT } from "../access/words";
import { Box } from "../components/box";
import { Pill } from "../components/pill";
import { draftIds } from "../profile/draft";
import { guardLeave } from "../profile/leave";

const STATE_KEY: Record<string, string> = {
  owner: "places.stateOwner",
  pending: "places.statePending",
  expired: "places.stateExpired",
  rejected: "places.stateRejected",
};

/** YOUR PLACES, the lower half of Switch place (MESITA-6720; web-business
 *  places/page.tsx + PlacesBoard): Selected, the place the menu works on,
 *  over Yours, the places you run or asked to run. The search above it is
 *  the Add screen's (./add-screen), which draws this. A new owner with
 *  nothing sees only the search. */
export function YourPlaces() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const t = useBusinessT(identity.data?.flags.business_language === true);
  const last = useLastPlace();

  if (identity.isPending) return <Skeleton style={styles.boneTall} />;
  if (identity.isError) return <ErrorState title={t("places.loadError")} message={identity.error.message} onRetry={() => void identity.refetch()} />;

  const { places, isSuperAdmin, invite_error: inviteError } = identity.data;
  // A failed invite read could be why the list is empty: say so (MESITA-6708).
  const inviteNote = inviteError ? (
    <Text role="small" tone="danger">
      {inviteError}
    </Text>
  ) : null;
  if (places.length === 0 && !isSuperAdmin) return inviteNote;

  const run = places.filter((p) => p.state === "owner");
  // The side menu's choice: your pick while you still run it (staff: any
  // place they opened), else the first place you run.
  const picked = last && (isSuperAdmin || run.some((p) => p.place_id === last.id)) ? last : null;
  const mine = run.find((p) => p.place_id === (picked?.id ?? run[0]?.place_id)) ?? null;
  const selected = picked
    ? { id: picked.id, name: mine?.name ?? picked.name, photo: mine?.photo ?? picked.photo, role: mine?.role ?? null }
    : mine
      ? { id: mine.place_id, name: mine.name, photo: mine.photo, role: mine.role }
      : null;
  const roleLine = selected?.role === "owner" ? "Owner" : selected?.role === "editor" ? "Editor" : isSuperAdmin ? "Mesita staff" : null;
  const go = (href: string) => router.push(href as Href);
  // Another place drops the draft of the one you leave (MESITA-6369).
  const away = (id: string, then: () => void) => guardLeave(t, then, draftIds().filter((d) => d !== id));

  return (
    <>
      {inviteNote}
      {selected ? (
        <Box>
          <BoxTitle title="Selected" sub={t("places.selectedSub")} />
          <View style={styles.selected}>
            <PlacePhoto photo={selected.photo ?? null} size={56} />
            <View style={styles.flex}>
              <Text role="strong" numberOfLines={1}>
                {selected.name ?? t("places.unnamed")}
              </Text>
              {roleLine ? (
                <Text role="small" tone="muted">
                  {roleLine}
                </Text>
              ) : null}
            </View>
            <Pill primary label="Open" onPress={() => go(placeHref(selected.id, "profile"))} />
          </View>
        </Box>
      ) : null}

      <Box>
        <BoxTitle title="Yours" sub={t("places.yoursSub")} />
        {places.length > 0 ? (
          <View>
            {places.map((p, i) => (
              <View key={p.place_id} style={[styles.row, i > 0 && styles.divider]}>
                <PlacePhoto photo={p.photo ?? null} size={48} />
                <View style={styles.flex}>
                  <Text role="body" numberOfLines={1}>
                    {p.name ?? t("places.unnamed")}
                  </Text>
                  <View style={styles.state}>
                    {p.state === "pending" ? <Icon name="clock" size={14} color={colors.muted} /> : null}
                    <Text role="small" tone="muted" style={styles.flex}>
                      {t(STATE_KEY[p.state] ?? "places.stateRejected")}
                    </Text>
                  </View>
                  {p.state === "rejected" && p.decision_note ? (
                    <Text role="small" tone="muted">
                      {t("places.rejectedNote", { note: p.decision_note })}
                    </Text>
                  ) : null}
                </View>
                {p.state === "owner" ? (
                  <View style={styles.actions}>
                    {selected?.id === p.place_id ? (
                      <View style={styles.picked}>
                        <Icon name="circle-check" size={16} color={colors.muted} />
                        <Text role="label" tone="muted">
                          Selected
                        </Text>
                      </View>
                    ) : (
                      <Pill label="Select" onPress={() => away(p.place_id, () => rememberPlace({ id: p.place_id, name: p.name ?? null, photo: p.photo ?? null }))} />
                    )}
                    <Pill primary label="Open" onPress={() => away(p.place_id, () => go(placeHref(p.place_id, "profile")))} />
                  </View>
                ) : (
                  <Pill label={p.state === "pending" ? "View" : "Claim again"} onPress={() => go(claimHref(p.place_id))} />
                )}
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <Icon name="store" size={24} color={colors.muted} />
            <Text role="small" tone="muted" style={styles.center}>
              {t("places.subNew")}
            </Text>

          </View>
        )}
      </Box>
    </>
  );
}

function BoxTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <View style={styles.boxTitle}>
      <Text role="heading" accessibilityRole="header">
        {title}
      </Text>
      <Text role="small" tone="muted">
        {sub}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  boneTall: { height: 240, borderRadius: radius["2xl"] },
  boxTitle: { gap: space.xs },
  selected: { flexDirection: "row", alignItems: "center", gap: space.lg, padding: space.lg, borderRadius: radius["2xl"], backgroundColor: colors.fillSoft },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.lg, paddingVertical: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  state: { flexDirection: "row", gap: space.xs, alignItems: "flex-start" },
  actions: { alignItems: "flex-end", gap: space.sm },
  picked: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 36, paddingHorizontal: space.sm },
  empty: { alignItems: "center", gap: space.sm, paddingHorizontal: 20, paddingVertical: space.xxl, borderRadius: radius["2xl"], backgroundColor: colors.fillSoft },
  center: { textAlign: "center", maxWidth: 280 },
});
