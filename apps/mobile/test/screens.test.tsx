// A render smoke test of the screens listed here (Home, Me, Update, sign-in,
// Search and the shared states): each state renders. Never its layout or copy;
// money logic is tested at the function level.

import { render } from "@testing-library/react-native";
import * as Updates from "expo-updates";

import { QueryClientProvider } from "@tanstack/react-query";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { setSession } from "@/features/auth";
import { CodeScreen } from "@/features/auth/screens/code-screen";
import { queryClient } from "@/lib/query";
import { PhoneScreen } from "@/features/auth/screens/phone-screen";
import { SuspendedScreen } from "@/features/auth/screens/suspended-screen";
import { applyUpdate, UpdateView } from "@/features/auth/screens/update-screen";
import { LocationProvider } from "@/features/discovery/location-context";
import { SearchScreen } from "@/features/discovery/screens/search-screen";
import { HomeView, type HomeState } from "@/features/discovery/screens/home-screen";
import { homeChips, POINT_BAR } from "@/features/discovery/families";
import { MeView, type MeState } from "@/features/settings/screens/me-screen";
import { PartnersView } from "@/features/settings/screens/partners-screen";

jest.mock("react-native-maps", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: (props: { children?: unknown }) => React.createElement(View, props, props.children),
    Marker: View,
    PROVIDER_GOOGLE: "google",
  };
});

// Search asks if its tab is the one on screen (MESITA-7470); here there is no tab.
jest.mock("expo-router", () => ({ ...jest.requireActual("expo-router"), useIsFocused: () => true }));

const nothing = () => undefined;
const error = { kind: "error" as const, message: "No.", offline: false, requestId: "r1" };
const homeError = { kind: "error" as const, offline: false };
const place = {
  id: "a", slug: null, name: "Pinto", category: "Bar", photo: null, priceLevel: 2, rating: 4.4, reviews: 583,
  hours: null, timezone: null, zone: null, distanceKm: 0.1, isPremier: true, isAd: true, lat: 25.6, lng: -100.3,
};

const home: HomeState[] = [
  { kind: "loading" }, { kind: "no-location" }, { kind: "social" }, { kind: "empty" }, homeError, { ...homeError, offline: true },
  { kind: "places", places: [place] },
  { kind: "places", places: [{ ...place, photo: null, googleOnly: true, googleId: "g1" }] },
  { kind: "places", places: [{ ...place, reservable: true, offers: { sell: ["voucher_1000"] } }] },
];
test.each(home)("Home: $kind", async (state) => {
  const view = await render(
    <HomeView state={state} location={{ lat: 19.41, lng: -99.16, name: "Roma" }} chips={homeChips()} chip="all" onChip={nothing} segments={POINT_BAR} lens="nearby" onLens={nothing} listKey="nearby:"
      isSaved={() => true} onSave={nothing} onShare={nothing} onGenerate={nothing} rank={null} showScores more={false} loadingMore={false} moreFailed={false} onMore={nothing} refreshing={false} onRefresh={nothing} onRetry={nothing} refreshFailed={false} generation={0} onEnd={nothing}
      onOpenPlace={nothing} onReserve={nothing} onOffers={nothing} onChooseLocation={nothing} onMenu={nothing} onAdd={nothing} />,
  );
  expect(view.toJSON()).not.toBeNull();
});

const profile = { id: "g", firstName: "Ana", lastName: null, sex: null, birthYear: null, birthday: null, phone: null, phoneVerified: false, instagramHandle: null, instagramProvedAt: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null };
const me: MeState[] = [
  { kind: "loading" }, error, { ...error, offline: true },
  { kind: "profile", profile, lastUpdated: null }, { kind: "profile", profile, lastUpdated: 1 },
];
test.each(me)("Me: $kind", async (state) => {
  const view = await render(<MeView state={state} onRetry={nothing} />);
  expect(view.toJSON()).not.toBeNull();
});

// Referrals (MESITA-6341; in steps since MESITA-7142; MESITA-7132): with the
// program off, or for a guest who left, nothing offers Create. On, Create
// shows. The bank account's button shows only while bank payouts are open:
// closed, Setup says the money is kept and offers nothing to tap.
const referrer = { partner: true, deactivated: false, code: null, payoutsOpen: false, bankAdded: false, bankReady: false, totals: [], earns: [] };
const earned = { ...referrer, totals: [{ currency: "usd", clearing_cents: 0, on_hold_cents: 0, needs_bank_cents: 4000, ready_cents: 0, problem_cents: 0, on_its_way_cents: 0, paid_cents: 0, owed_back_cents: 0 }] };
const unread = { data: undefined, failed: false };
const ready = { data: { kind: "ready" as const, data: { testMode: false, purchases: [] } }, failed: false };
const moved = { data: { kind: "ready" as const, data: { testMode: false, payouts: [] } }, failed: false };
const referrals = [
  { name: "off by the standing", standing: { on: false as const }, off: false, purchases: unread, taps: false },
  { name: "off by a list", standing: { on: true as const, standing: referrer }, off: true, purchases: ready, taps: false },
  { name: "left", standing: { on: true as const, standing: { ...referrer, deactivated: true } }, off: false, purchases: ready, taps: false, kept: true },
  { name: "on, nothing earned", standing: { on: true as const, standing: referrer }, off: false, purchases: ready, taps: true, kept: true },
  { name: "earned, bank payouts closed", standing: { on: true as const, standing: earned }, off: false, purchases: ready, taps: true, kept: true },
  { name: "earned, bank payouts open", standing: { on: true as const, standing: { ...earned, payoutsOpen: true } }, off: false, purchases: ready, taps: true, bank: true },
  { name: "left with money owed, bank payouts open", standing: { on: true as const, standing: { ...earned, deactivated: true, payoutsOpen: true } }, off: false, purchases: ready, taps: false, bank: true },
];
test.each(referrals)("Referrals: $name", async ({ standing, off, purchases, taps, bank = false, kept = false }) => {
  const view = await render(
    <QueryClientProvider client={queryClient}>
      <PartnersView standing={standing} standingFailed={false} purchases={purchases} payouts={moved} off={off}
        refreshing={false} onRefresh={nothing} onReload={nothing} onOff={nothing} onOpen={() => {}} />
    </QueryClientProvider>,
  );
  const shown = (id: string) => view.queryAllByTestId(id, { includeHiddenElements: true }).length > 0;
  expect(shown("partners-page")).toBe(true);
  expect([shown("partners-generate"), shown("bank-button"), shown("bank-closed")]).toEqual([taps, bank, kept]);
});

test.each(["downloading", "failed", "store"] as const)("Update: %s", async (state) => {
  const view = await render(<UpdateView state={state} onRetry={nothing} onStore={nothing} />);
  expect(view.toJSON()).not.toBeNull();
});

test("sign-in, suspended and the shared states", async () => {
  setSession({ notice: "You were signed out.", suspended: "Write to us." });
  for (const screen of [
    <PhoneScreen key="1" onSent={nothing} />,
    <CodeScreen key="2" phone="+52" onWrongNumber={nothing} />,
    <SuspendedScreen key="3" />,
    <EmptyState key="4" title="None." />,
    <ErrorState key="5" message="No." />,
    <QueryClientProvider key="7" client={queryClient}>
      <LocationProvider>
        <SearchScreen onChooseLocation={nothing} onAsk={() => undefined} onMenu={nothing} onOpen={nothing} />
      </LocationProvider>
    </QueryClientProvider>,
  ]) {
    // Sign-in reads the last way used through the query cache, as every screen in the app may.
    expect((await render(<QueryClientProvider client={queryClient}>{screen}</QueryClientProvider>)).toJSON()).not.toBeNull();
  }
});

test("the update screen never loops", async () => {
  const check = Updates.checkForUpdateAsync as jest.Mock;
  expect(await applyUpdate()).toBe("store");
  check.mockResolvedValue({ isAvailable: true, manifest: { id: "u2" } });
  expect(await applyUpdate()).toBe("reloading");
  // Still refused after applying it.
  expect(await applyUpdate()).toBe("store");
  expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
  check.mockResolvedValue({ isAvailable: true, manifest: { id: "u3" } });
  (Updates.fetchUpdateAsync as jest.Mock).mockRejectedValueOnce(new Error("offline"));
  expect(await applyUpdate()).toBe("failed");
  expect(await applyUpdate()).toBe("reloading");
});
