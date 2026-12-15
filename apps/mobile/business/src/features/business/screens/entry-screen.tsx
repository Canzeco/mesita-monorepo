import { useRouter, type Href } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Spinner } from "@/components/spinner";
import { useErrorCopy } from "@/lib/error-copy";
import { businessColors as colors } from "@/theme";

import { PLACES, homeTab, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";

/** Where Business opens (the web's post-sign-in): one place you run → its
 *  live bids, or Customers while the `bids` flag is off (MESITA-6782); several, none, or Mesita staff → Places. */
export function EntryScreen() {
  const router = useRouter();
  const identity = useBusinessIdentity();
  const said = useErrorCopy(identity.error);
  const data = identity.data;
  useEffect(() => {
    if (!data) return;
    const owned = data.places.filter((p) => p.state === "owner");
    router.replace((owned.length === 1 ? placeHref(owned[0].place_id, homeTab(data.flags.bids === true)) : PLACES) as Href);
  }, [data, router]);
  if (identity.error) {
    return <ErrorState message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void identity.refetch()} />;
  }
  return (
    <View style={styles.wait}>
      <Spinner />
    </View>
  );
}

const styles = StyleSheet.create({
  wait: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.page },
});
