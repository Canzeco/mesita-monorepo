import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack, useRouter, useSegments, type Href } from "expo-router";
import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";

import { headerOptions } from "@/components/header";
import { ToastLine } from "@/components/toast";
import { WordsProvider, type ComponentWords } from "@/components/words";
import {
  isBusinessPath,
  listen,
  noteMember,
  peekTarget,
  RouteError,
  ROUTE_GROUPS,
  SignGate,
  start,
  takeTarget,
  useGate,
  useMyProfile,
  useSignInHref,
  type RootRoute,
} from "@/features/auth";
import { readSide } from "@/features/business";
import { LocationProvider, usePendingSave } from "@/features/discovery";
import { useOpenTappedPush, useRegisterPush } from "@/features/notifications";
import { useReservationsLive } from "@/features/reservations";
import { useFollowLanguage } from "@/features/settings";
import { useWalletLive } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { queryClient } from "@/lib/query";
import { RealtimeProvider } from "@/lib/realtime";
import { setAccountIncomplete } from "@/lib/sign-gate";
import { startReporting } from "@/lib/report";
import { useStripeReturn } from "@/lib/stripe";
import { useToast } from "@/lib/toast";
import { followUpdates } from "@/lib/updates";

export { RouteError as ErrorBoundary };

export const unstable_settings = { anchor: "(tabs)" };

startReporting();
void SplashScreen.preventAutoHideAsync();

// The web's floating window over the dimmed screen.
const WINDOW = { headerShown: false, presentation: "transparentModal", animation: "fade" } as const;

const OPTIONS: Record<RootRoute, ComponentProps<typeof Stack.Screen>["options"]> = {
  "(tabs)": { headerShown: false },
  categories: WINDOW,
  location: WINDOW,
  welcome: WINDOW,
  "sign-in": { headerShown: false, presentation: "modal", statusBarStyle: "light" },
  update: { headerShown: false },
  suspended: { headerShown: false },
  // An account mid-onboarding may leave it and browse as anonymous, as on
  // the web (MESITA-5522): Back is there.
  onboarding: { title: "About you" },
  place: { headerShown: false },
  // The step wizard draws its own header (back, the place, the step
  // progress) — the web's ReserveStepNav, not a plain title bar.
  reserve: { headerShown: false, presentation: "modal" },
  reservations: { headerShown: false },
  social: { headerShown: false },
  wallet: { headerShown: false },
  // The Business side covers the tabs; no swipe leaves it by accident (docs/mobile-app/business-side.md).
  business: { headerShown: false, gestureEnabled: false, animation: "fade" },
  // The Business kit's sample page (dev and simulator builds only).
  kit: { headerShown: false },
};

export default function RootLayout() {
  useEffect(() => {
    const stop = listen();
    void start();
    return stop;
  }, []);
  const t = useT();
  // The shared components' own sentences, in the guest's language (MESITA-5833).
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
        <LocationProvider>
          <Live>
            <Root />
          </Live>
        </LocationProvider>
      </WordsProvider>
    </QueryClientProvider>
  );
}

const screens = (names: readonly RootRoute[], light: boolean = false) =>
  names.map((name) => (
    <Stack.Screen
      key={name}
      name={name}
      // The tab bar hands its status bar to this screen, not to the tab's.
      options={name === "(tabs)" ? { ...OPTIONS[name], statusBarStyle: light ? "light" : "dark" } : OPTIONS[name]}
    />
  ));

/** The guest's one Realtime channel (MESITA-5814): a member past onboarding,
 *  with the server's `realtime` flag on. Anyone else opens nothing. */
function Live({ children }: { children: ReactNode }) {
  const { gate, member } = useGate();
  const profile = useMyProfile().data;
  const userId = gate === "open" && member && profile ? profile.id : null;
  return (
    <RealtimeProvider userId={userId} enabled={profile?.realtime === true}>
      {children}
    </RealtimeProvider>
  );
}

function Root() {
  const { gate, member, signedIn } = useGate();
  const signInHref = useSignInHref();
  const router = useRouter();
  const segments = useSegments() as string[];
  // Signed out, the third tab is the photo.
  const onPhoto = !signedIn && segments[0] === "(tabs)" && segments[1] === "me";
  // Home's header row is ink (MESITA-6503): its status bar is light too.
  const onHome = segments[0] === "(tabs)" && (segments[1] === undefined || segments[1] === "(home)");
  usePendingSave();
  const said = useToast();
  // The guest's language (MESITA-5827): saved, else the phone's, behind guest_language.
  useFollowLanguage();
  // A member whose phone allows notifications registers on launch (MESITA-5626).
  useRegisterPush(member);
  // A tapped push opens Notifications (MESITA-5992), once the member is in.
  useOpenTappedPush(gate === "open" && member);
  // The bank's page of a 3-D Secure check returns to Stripe (MESITA-5992).
  useStripeReturn();
  // Reservations and the balance follow the guest's channel (MESITA-5814).
  useReservationsLive();
  useWalletLive();

  // AN ACCOUNT MID-ONBOARDING BROWSES AS ANONYMOUS (MESITA-5522, the web's
  // MESITA-4246): its calls go through the anonymous table, and a return
  // asked for now waits until onboarding is done.
  const onboarding = gate === "onboarding";
  useEffect(() => {
    setAccountIncomplete(onboarding);
    noteMember(member);
  }, [onboarding, member]);

  // A sign-in that still owes the profile goes straight on to it, as the
  // web's Sign does; an app reopened mid-onboarding just browses.
  const signedInBefore = useRef<boolean | null>(null);
  useEffect(() => {
    if (gate === "starting") return;
    const before = signedInBefore.current;
    signedInBefore.current = signedIn;
    // Signed in as Business, onboarding waits for the guest side (docs/mobile-app/business-side.md).
    if (before === false && signedIn && onboarding && !isBusinessPath(peekTarget())) router.push("/onboarding");
  }, [gate, signedIn, onboarding, router]);

  useEffect(() => {
    if (gate !== "starting") void SplashScreen.hideAsync();
    const target = takeTarget(gate, member);
    if (target) router.push(target as Href);
  }, [gate, member, router]);

  // Reopened on the side it was left on (docs/mobile-app/business-side.md): Business over Home.
  const sideRestored = useRef(false);
  useEffect(() => {
    if (gate === "starting" || sideRestored.current) return;
    sideRestored.current = true;
    if (!signedIn || (gate !== "open" && gate !== "onboarding")) return;
    void readSide().then((side) => {
      if (side === "business") router.push("/business");
    });
  }, [gate, signedIn, router]);

  // A task is any screen above the tabs. The update screen applies its own.
  const taskOpen = useRef(false);
  useEffect(() => {
    taskOpen.current = segments[0] !== "(tabs)";
  }, [segments]);
  useEffect(() => followUpdates(() => taskOpen.current), []);

  // No navigator at all until the device's own storage has answered.
  if (gate === "starting") return null;

  const open = gate === "open";
  const browsing = open || onboarding;
  return (
    <>
    <Stack screenOptions={headerOptions}>
      <Stack.Protected guard={gate === "update"}>{screens(ROUTE_GROUPS.update)}</Stack.Protected>
      <Stack.Protected guard={gate === "suspended"}>{screens(ROUTE_GROUPS.suspended)}</Stack.Protected>
      <Stack.Protected guard={browsing}>{screens(ROUTE_GROUPS.everyone, onPhoto || onHome)}</Stack.Protected>
      {/* After the tabs, so an app reopened mid-onboarding opens on Home. */}
      <Stack.Protected guard={onboarding}>{screens(ROUTE_GROUPS.onboarding)}</Stack.Protected>
      <Stack.Protected guard={browsing && !signedIn}>{screens(ROUTE_GROUPS.anonymousOnly)}</Stack.Protected>
      <Stack.Protected guard={open && member} redirectTo={browsing ? signInHref : undefined}>
        {screens(ROUTE_GROUPS.membersOnly)}
      </Stack.Protected>
      <Stack.Protected guard={browsing && signedIn} redirectTo={browsing ? "/sign-in" : undefined}>
        {screens(ROUTE_GROUPS.signedIn)}
      </Stack.Protected>
    </Stack>
    {/* The "Sign in to …" card (MESITA-5511): over whatever screen asked. */}
    <SignGate />
    {/* The passing line (lib/toast.ts): "Reservation cancelled.", "Liked". */}
    <ToastLine message={said?.message ?? null} />
    </>
  );
}
