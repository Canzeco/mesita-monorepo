import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { PageLoading } from "@/components/page-loading";
import { TaskHeader } from "@/components/task-header";
import { useT } from "@/lib/i18n/useT";
import { colors } from "@/theme";

import { addMyPlace, addRefusal, MY_PLACES_KEY, myPlacesQuery } from "../my-places";

/** A PLACE'S LINK, OPENED IN MESITA MINI (MESITA-8063): a link never acts, so
 *  the card is added by one tap here. A place already in the wallet opens. */
export function AddCardLinkScreen({ placeId, name, onBack, onAdded, onProfile }: {
  placeId: string;
  /** The place's name (features/auth reads it); null while unknown. */
  name: string | null;
  onBack: () => void;
  onAdded: (placeId: string) => void;
  onProfile: () => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const mine = useQuery({ ...myPlacesQuery, select: (places) => places.some((p) => p.place_id === placeId) });
  const add = useMutation({
    mutationFn: () => addMyPlace(placeId, "link"),
    onSuccess: async (r) => {
      await client.invalidateQueries({ queryKey: MY_PLACES_KEY });
      onAdded(r.place.place_id);
    },
  });
  const held = mine.data === true && add.isIdle;
  useEffect(() => {
    if (held) onAdded(placeId);
  }, [held, onAdded, placeId]);
  if (mine.isPending || held) return <PageLoading />;
  const no = add.isError ? addRefusal(add.error) : null;
  return (
    <View style={styles.page}>
      <TaskHeader title={t("pay.mini.addCard")} back={onBack} />
      <EmptyState
        icon="wallet"
        title={name ?? t("pay.label.aMesitaPlace")}
        message={t(no?.key ?? "pay.mini.addCardLine")}
        action={
          no?.profile
            ? { label: t("pay.mini.openProfile"), onPress: onProfile }
            : no && !no.retry
              ? undefined
              : { label: t(no ? "app.label.tryAgain" : "pay.mini.addCard"), onPress: () => (add.isPending ? undefined : add.mutate()) }
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.paper } });
