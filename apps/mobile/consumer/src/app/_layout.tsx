import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack, useRouter, useSegments, type Href } from "expo-router";
import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";

import { headerOptions } from "@/components/header";
import { ToastLine } from "@/components/toast";
import { WordsProvider, type ComponentWords } from "@/components/words";
import {
  listen,
  noteMember,
  RouteError,
  ROUTE_GROUPS,
  start,
  takeTarget,
  useGate,
  useMyProfile,
  type RootRoute,
} from "@/features/auth";
import { LocationProvider } from "@/features/discovery";
import { useOpenTappedPush, useRegisterPush } from "@/features/notifications";
import { useReservationsLive } from "@/features/reservations";
import { useFollowLanguage } from "@/features/settings";
import { useWalletLive } from "@/features/wallet";
import { followTexts } from "@/lib/i18n/served-texts";
import { useT } from "@/lib/i18n/useT";
import { queryClient } from "@/lib/query";
import { RealtimeProvider } from "@/lib/realtime";
import { startReporting } from "@/lib/report";
import { useStripeReturn } from "@/lib/stripe";
import { useToast } from "@/lib/toast";
import { followUpdates } from "@/lib/updates";
import i18n from "@/lib/i18n/config";

export { RouteError as ErrorBoundary };

export const unstable_settings = { anchor: "(tabs)" };

startReporting();
void SplashScreen.preventAutoHideAsync();

// A PAGE SLIDES IN FROM THE RIGHT (Pato, MESITA-7135: "eso tiene que ser un
// estándar en toda la app"): the stack's own push, so no page here sets a
// presentation or an animation. Only a small window over the screen fades.
// The web's floating window over the dimmed screen: no ground of its own, or the
// page behind it goes blank (MESITA-7181).
const WINDOW = { headerShown: false, presentation: "transparentModal", animation: "fade", contentStyle: { backgroundColor: "transparent" } } as const;

const OPTIONS: Record<RootRoute, ComponentProps<typeof Stack.Screen>["options"]> = {
  "(tabs)": { headerShown: false },
  categories: WINDOW,
  // Stripe's card sheet over the page that asked (MESITA-7181).
  "add-card": WINDOW,
  ask: { get title() { return i18n.t("app.label.memo"); } },
  // Its own pages since MESITA-6940, each drawing its header.
  location: { headerShown: false },
  // Signed out, sign-in is the whole app (MESITA-6842): a page, not a modal.
  "sign-in": { headerShown: false, statusBarStyle: "light", animation: "fade" },
  update: { headerShown: false },
  suspended: { headerShown: false },
  // A new account owes its profile before anything else (MESITA-6842); the
  // screen has its own Sign out.
  onboarding: { get title() { return i18n.t("app.label.aboutYou"); }, headerBackVisible: false, gestureEnabled: false },
  place: { headerShown: false },
  // Pay's pages and Tickets stand above the tabs (MESITA-7135).
  pay: { headerShown: false },
  tickets: { headerShown: false },
  // The step wizard draws its own header (back, the place, the step
  // progress) — the deleted web guest app's ReserveStepNav, not a plain title bar.
  reserve: { headerShown: false },
  reservations: { headerShown: false },
  social: { headerShown: false },
  wallet: { headerShown: false },
};

export default function RootLayout() {
  useEffect(() => {
    const stop = listen();
    void start();
    return stop;
  }, []);
  // What an admin changed in Admin › Translation (MESITA-7423).
  useEffect(() => followTexts(), []);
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
  const router = useRouter();
  const segments = useSegments() as string[];
  // Home's header row is ink (MESITA-6503): its status bar is light too.
  const onHome = segments[0] === "(tabs)" && (segments[1] === undefined || segments[1] === "(home)");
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

  // A return asked for before sign-in waits until onboarding is done.
  const onboarding = gate === "onboarding";
  useEffect(() => {
    noteMember(member);
  }, [member]);

  useEffect(() => {
    if (gate !== "starting") void SplashScreen.hideAsync();
    const target = takeTarget(gate, member);
    if (target) router.push(target as Href);
  }, [gate, member, router]);

  // A task is any screen above the tabs. The update screen applies its own.
  const taskOpen = useRef(false);
  useEffect(() => {
    taskOpen.current = segments[0] !== "(tabs)";
  }, [segments]);
  useEffect(() => followUpdates(() => taskOpen.current), []);

  // No navigator at all until the device's own storage has answered.
  if (gate === "starting") return null;

  // NO GUEST MODE (MESITA-6842): one of five states, each with its own
  // screens. Signed out is only sign-in; a new account is only onboarding;
  // everything else is a member's. A link opened before then lands on the
  // one screen there is, and comes back once the member is in (takeTarget).
  const open = gate === "open";
  const wall = open && !signedIn ? "/sign-in" : onboarding ? "/onboarding" : undefined;
  return (
    <>
    <Stack screenOptions={headerOptions}>
      <Stack.Protected guard={gate === "update"}>{screens(ROUTE_GROUPS.update)}</Stack.Protected>
      <Stack.Protected guard={gate === "suspended"}>{screens(ROUTE_GROUPS.suspended)}</Stack.Protected>
      <Stack.Protected guard={open && !signedIn}>{screens(ROUTE_GROUPS.signedOut)}</Stack.Protected>
      <Stack.Protected guard={onboarding}>{screens(ROUTE_GROUPS.onboarding)}</Stack.Protected>
      <Stack.Protected guard={open && member} redirectTo={wall}>
        {screens(ROUTE_GROUPS.member, onHome)}
      </Stack.Protected>
    </Stack>
    {/* The passing line (lib/toast.ts): "Reservation cancelled.", "Liked". */}
    <ToastLine message={said?.message ?? null} />
    </>
  );
}
