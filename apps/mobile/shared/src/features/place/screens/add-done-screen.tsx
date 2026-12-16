import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { rememberCreatedPlace } from "../created";
import { BUILD_POLL_MS, getPlaceCreate, placeCreateReadFailureView, placeCreateReturnView, RETURN_POLL_MS, type ReturnView } from "../place-create";

// BACK FROM PAYING TO ADD A PLACE (MESITA-6289, the deleted web guest app's PlaceCreateReturn,
// MESITA-5180). Asks consumer-place-create-get every 2 s for up to 30 s
// (each ask also moves the payment along) and says only what the status
// says: created opens the place; refunded says the money is on its way back;
// still going after 30 s says it will be on Mesita in a few minutes. A
// cancel rides every ask until one lands. A failed read keeps asking; only a
// definite 4xx says it went wrong. A made place builds for about two minutes
// (MESITA-6926): "Building the profile…", asked every 3 s for up to 5
// minutes, then it opens, or says it will be on Mesita shortly.

type Shown = ReturnView | { kind: "failed" };

export function AddDoneScreen({
  rowId,
  cancelled,
  gid = null,
  onOpen,
  onSearch,
}: {
  rowId: string;
  cancelled: boolean;
  gid?: string | null;
  onOpen: (placeId: string) => void;
  onSearch: () => void;
}) {
  const t = useT();
  const [shown, setShown] = useState<Shown>({ kind: "poll" });
  const openRef = useRef(onOpen);
  useEffect(() => {
    openRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    if (!rowId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    let cancelSent = false;
    const ask = async () => {
      try {
        const payment = await getPlaceCreate(rowId, { cancel: cancelled && !cancelSent });
        cancelSent = true;
        if (!live) return;
        const view = placeCreateReturnView(payment, { elapsedMs: Date.now() - started, cancelled });
        if (view.kind === "open") {
          if (gid) rememberCreatedPlace(gid, view.placeId);
          openRef.current(view.placeId);
          return;
        }
        setShown(view);
        if (view.kind === "poll") timer = setTimeout(() => void ask(), RETURN_POLL_MS);
        if (view.kind === "building") timer = setTimeout(() => void ask(), BUILD_POLL_MS);
      } catch (err) {
        if (!live) return;
        const next = placeCreateReadFailureView(err, Date.now() - started);
        if (next === "retry") timer = setTimeout(() => void ask(), RETURN_POLL_MS);
        else if (next === "failed") setShown({ kind: "failed" });
        else setShown(next);
      }
    };
    void ask();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [rowId, cancelled, gid]);

  const view: Shown = rowId ? shown : { kind: "failed" };
  if (view.kind === "building") {
    return (
      <View style={styles.page} accessibilityLiveRegion="polite" testID="add-done">
        <Spinner size="lg" label={t("search.return.building")} />
        <Text role="body" style={styles.center}>{t("search.return.building")}</Text>
      </View>
    );
  }
  if (view.kind === "poll" || view.kind === "open") {
    return (
      <View style={styles.page} accessibilityLiveRegion="polite" testID="add-done">
        <Spinner size="lg" label={t("search.return.confirming")} />
        <Text role="heading" style={styles.center}>{t("search.return.confirmingNow")}</Text>
        <Text role="small" tone="muted" style={styles.center}>{t("search.return.fewSeconds")}</Text>
      </View>
    );
  }
  const tone = view.kind === "failed" ? "error" : view.tone;
  return (
    <View style={styles.page} accessibilityLiveRegion="polite" testID="add-done">
      <View style={styles.mark}>
        <Icon name={tone === "ok" ? "circle-check" : tone === "error" ? "x-circle" : "info"} size={24} strokeWidth={2} />
      </View>
      <Text role="heading" style={styles.center}>{view.kind === "failed" ? t("search.return.wrong") : t(view.title)}</Text>
      <Text role="small" tone="muted" style={styles.center}>{view.kind === "failed" ? t("search.return.notFound") : t(view.line, view.values ?? {})}</Text>
      <Button label={t("search.return.backToSearch")} onPress={onSearch} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.xl, backgroundColor: colors.paper },
  center: { textAlign: "center" },
  mark: { width: 56, height: 56, borderRadius: radius["2xl"], alignItems: "center", justifyContent: "center", backgroundColor: colors.fill, marginBottom: space.sm },
});
