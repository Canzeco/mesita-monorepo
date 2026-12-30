import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { PageLoading } from "@/components/page-loading";
import { TaskHeader } from "@/components/task-header";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors } from "@/theme";

import { notRefreshed } from "../components/last-updated";
import { addMyPlace, addRefusal, MY_PLACES_KEY, myPlacesQuery } from "../my-places";

/** A PLACE'S LINK, OPENED IN MESITA WALLET (MESITA-8063): a link never acts, so
 *  the card is added by one tap here. A place already in the wallet opens.
 *  The header is drawn in every state, so there is always a way back, and a
 *  wallet that could not be read says so (offline it waits and never fails)
 *  instead of spinning (MESITA-8079). */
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
  const unread = mine.data === undefined;
  const no = add.isError ? addRefusal(add.error) : null;
  return (
    <View style={styles.page}>
      <TaskHeader title={t("pay.wallet.addCard")} back={onBack} />
      {unread && notRefreshed(mine) ? (
        <ErrorState
          title={t("pay.wallet.loadFailed")}
          message={t("pay.checkConnection")}
          offline={mine.fetchStatus === "paused" || (mine.error instanceof EdgeError && mine.error.kind === "network")}
          onRetry={() => void mine.refetch()}
        />
      ) : unread || held ? (
        <PageLoading />
      ) : no?.key === "app.error.noConnection" ? (
        <ErrorState message="" offline onRetry={() => add.mutate()} />
      ) : (
        <EmptyState
          icon="wallet"
          title={name ?? t("pay.label.aMesitaPlace")}
          message={t(no?.key ?? "pay.wallet.addCardLine")}
          action={
            no?.profile
              ? { label: t("pay.wallet.openProfile"), onPress: onProfile }
              : no && !no.retry
                ? undefined
                : { label: t(no ? "app.label.tryAgain" : "pay.wallet.addCard"), onPress: () => (add.isPending ? undefined : add.mutate()) }
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.paper } });
