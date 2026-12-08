import { useRouter, type Href } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Spinner } from "@/components/spinner";
import { useErrorCopy } from "@/lib/error-copy";
import { colors } from "@/theme";

import { PLACES } from "../access/menu";
import { isNotYours, useFramePlace } from "../access/queries";
import { forgetPlace, rememberPlace } from "../access/side";

/** One place (the web's places/[id]/layout): the server is asked once
 *  (business-place-get lets in whoever runs it and Mesita staff, and 404s
 *  everyone else); the place becomes the one the menu works on. */
export function PlaceFrame({ placeId, children }: { placeId: string; children: ReactNode }) {
  const router = useRouter();
  const place = useFramePlace(placeId);
  const said = useErrorCopy(place.error);
  const read = place.data;
  const notYours = isNotYours(place.error);
  useEffect(() => {
    if (read) rememberPlace({ id: read.id, name: read.name, photo: read.photo });
  }, [read]);
  useEffect(() => {
    if (notYours) forgetPlace(placeId);
  }, [notYours, placeId]);
  if (notYours) {
    return (
      <EmptyState
        icon="store"
        title="Not your place"
        message="Only the people who run this place, and Mesita, open it here."
        action={{ label: "Find and claim your place", onPress: () => router.replace(PLACES as Href) }}
      />
    );
  }
  if (place.error && !read) return <ErrorState message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void place.refetch()} />;
  if (!read) {
    return (
      <View style={styles.wait}>
        <Spinner />
      </View>
    );
  }
  return <View style={styles.page}>{children}</View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  wait: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.page },
});
