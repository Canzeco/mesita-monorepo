import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { FormScroll } from "@/components/form-scroll";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import { PLACES, placeHref } from "../access/menu";
import { useBusinessIdentity, useCapabilities } from "../access/queries";
import { useBusinessT } from "../access/words";
import { ClaimForm } from "../components/claim-form";
import { OnboardingSteps } from "../components/onboarding-steps";
import { PageHead } from "../components/page-head";
import { findPlaces, type ClaimablePlace } from "../places/api";

/** CLAIM ONE PLACE (web-business claim/[placeId]/page.tsx): a deep link,
 *  Claim again, or View on a request under review. An owner lands on the
 *  place; a place nobody can find is "Not found". */
export function ClaimScreen({ placeId, added, flowId: flowParam = null }: { placeId: string; added: boolean; flowId?: string | null }) {
  const router = useRouter();
  // MESITA-7700 (the web's claim page): with Premier off the upgrade flow is
  // dropped and the claim is a plain one.
  const flowId = useCapabilities().premier ? flowParam : null;
  const identity = useBusinessIdentity();
  const t = useBusinessT(identity.data?.flags.business_language === true);
  const found = useQuery({
    queryKey: ["business", "claim", placeId],
    queryFn: ({ signal }) => findPlaces({ placeId }, signal),
  });

  if (found.isPending) {
    return (
      <View style={[styles.page, styles.body]}>
        <Skeleton style={styles.boneHead} />
        <Skeleton style={styles.bone} />
      </View>
    );
  }
  if (found.isError) return <ErrorState message={found.error.message} onRetry={() => void found.refetch()} />;
  const hit = found.data[0];
  if (!hit?.id) return <ErrorState title="Not found" message={t("places.loadError")} onRetry={() => router.replace(PLACES as Href)} />;
  const place = hit as ClaimablePlace;
  if (place.mine === "owner") return <Redirect href={placeHref(place.id, "profile") as Href} />;

  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body}>
      <PageHead title={place.name ?? t("places.unnamed")} sub={place.address} />
      <Pressable accessibilityRole="link" onPress={() => router.replace(PLACES as Href)} style={styles.back}>
        <Icon name="arrow-left" size={16} color={colors.muted} />
        <Text role="label" tone="muted">
          Places
        </Text>
      </Pressable>
      <OnboardingSteps current={3} t={t} />
      {added ? (
        <View style={styles.added}>
          <Text role="small">{t("claim.added", { name: place.name ?? t("claim.yourPlace") })}</Text>
        </View>
      ) : null}
      <ClaimForm key={place.id} place={place} t={t} flowId={flowId} />
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl },
  back: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 32 },
  added: { padding: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft },
  boneHead: { height: 56, borderRadius: radius.lg },
  bone: { height: 280, borderRadius: radius["2xl"] },
});
