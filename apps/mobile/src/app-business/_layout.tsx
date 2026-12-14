import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, type ComponentProps } from "react";

import { headerOptions } from "@/components/header";
import { ToastLine } from "@/components/toast";
import { WordsProvider, type ComponentWords } from "@/components/words";
import { BUSINESS_ROUTE_GROUPS, listen, noteMember, RouteError, start, takeTarget, useGate, type BusinessRootRoute } from "@/features/auth";
import { useOpenTappedPush, useRegisterPush } from "@/features/notifications";
import { useFollowLanguage } from "@/features/settings";
import { useT } from "@/lib/i18n/useT";
import { queryClient } from "@/lib/query";
import { startReporting } from "@/lib/report";
import { useToast } from "@/lib/toast";
import { followUpdates } from "@/lib/updates";

export { RouteError as ErrorBoundary };

// MESITA BUSINESS (docs/mobile-app/two-apps.md, MESITA-6832): a place's app,
// its own store app beside Mesita. Signed out it is one screen, Sign in with
// Google; signed in it is the Business frame (`business/`), the web
// console's twin (docs/mobile-app/business-side.md). The guest's screens are
// not in this bundle: a guest's page opens the Mesita app (lib/other-app.ts).

startReporting();
void SplashScreen.preventAutoHideAsync();

const OPTIONS: Record<BusinessRootRoute, ComponentProps<typeof Stack.Screen>["options"]> = {
  index: { headerShown: false },
  "sign-in": { headerShown: false, animation: "fade" },
  // The frame draws its own top bar; no swipe leaves it by accident.
  business: { headerShown: false, gestureEnabled: false, animation: "fade" },
  "delete-account": { title: "Delete account" },
  update: { headerShown: false },
  suspended: { headerShown: false },
  // The Business kit's sample page (dev and simulator builds only).
  kit: { headerShown: false },
};

const screens = (names: readonly BusinessRootRoute[]) => names.map((name) => <Stack.Screen key={name} name={name} options={OPTIONS[name]} />);

export default function RootLayout() {
  useEffect(() => {
    const stop = listen();
    void start();
    return stop;
  }, []);
  const t = useT();
  const words = useMemo<ComponentWords>(
    () => ({
      somethingWrong: t("search.return.wrong"),
      noConnection: t("app.error.noConnection"),
      verifiedOnMesita: t("me.instagram.markVerified"),
      notVerifiedOnMesita: t("me.instagram.markNotVerified"),
      verifiedLine: t("me.instagram.markVerifiedLine"),
      notVerifiedLine: t("me.instagram.markNotVerifiedLine"),
      removeSavedTitle: t("me.saved.removeTitle"),
      removeSavedNamed: (name) => t("me.saved.removeNamed", { name }),
      removeSavedPlace: t("me.saved.removePlace"),
    }),
    [t],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <WordsProvider words={words}>
        <Root />
      </WordsProvider>
    </QueryClientProvider>
  );
}

function Root() {
  const { gate, member, signedIn } = useGate();
  const router = useRouter();
  const said = useToast();
  useFollowLanguage();
  // A team's bid push (MESITA-6545) reaches this app too, for any signed-in
  // account (an owner need not have a finished guest profile, MESITA-6840);
  // a tap opens Bids, or, for a guest's push, the Mesita app (useOpenTappedPush).
  useRegisterPush(signedIn);
  useOpenTappedPush(signedIn && gate !== "starting");

  useEffect(() => {
    noteMember(member);
  }, [member]);

  // A link opened before sign-in comes back once signed in (auth/target.ts).
  useEffect(() => {
    if (gate !== "starting") void SplashScreen.hideAsync();
    const target = takeTarget(gate, member);
    if (target) router.push(target as Href);
  }, [gate, member, router]);

  useEffect(() => followUpdates(() => false), []);

  if (gate === "starting") return null;
  const browsing = gate === "open" || gate === "onboarding";
  return (
    <>
      <Stack screenOptions={headerOptions}>
        <Stack.Protected guard={gate === "update"}>{screens(BUSINESS_ROUTE_GROUPS.update)}</Stack.Protected>
        <Stack.Protected guard={gate === "suspended"}>{screens(BUSINESS_ROUTE_GROUPS.suspended)}</Stack.Protected>
        <Stack.Protected guard={browsing}>{screens(BUSINESS_ROUTE_GROUPS.everyone)}</Stack.Protected>
        <Stack.Protected guard={browsing && !signedIn}>{screens(BUSINESS_ROUTE_GROUPS.anonymousOnly)}</Stack.Protected>
        {/* Any signed-in account, onboarded as a guest or not; the frame's own door asks for Google. */}
        <Stack.Protected guard={browsing && signedIn} redirectTo="/sign-in">
          {screens(BUSINESS_ROUTE_GROUPS.signedIn)}
        </Stack.Protected>
      </Stack>
      <ToastLine message={said?.message ?? null} />
    </>
  );
}
