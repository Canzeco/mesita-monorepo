import * as Updates from "expo-updates";
import { useT } from "@/lib/i18n/useT";
import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";

import { Button } from "@/components/button";
import { Screen } from "@/components/screen";
import { Text } from "@/components/text";
import { STORE_RELEASED, variant } from "@/lib/build";
import { plain } from "@/lib/storage";
import { openExternal } from "@/lib/open-external";
import { thisApp, type App } from "@/lib/other-app";

type UpdateState = "downloading" | "failed" | "store";

const TRIED = "mesita.update.tried";

// Before a store release exists a tester's build, production variant too
// (builds 11 to 15 went to TestFlight), comes from TestFlight or the APK page
// of its Expo project. Each page has an https twin for a phone that cannot
// open the app link (no TestFlight, no Play Store). The App Store id is
// eas.json's submit.production.ios.ascAppId.
// Each app is its own Expo project (docs/mobile-app/two-apps.md); Mesita
// Business has no store release yet.
const EXPO_PROJECT: Record<App, string> = { consumer: "mesita-mobile-consumer", business: "mesita-business", wallet: "mesita-mini" };
const EXPO_BUILDS = `https://expo.dev/accounts/canzeco/projects/${EXPO_PROJECT[thisApp]}/builds`;
const STORE: { page: string; web: string } =
  STORE_RELEASED && variant === "production" && thisApp === "consumer"
    ? Platform.select({
        ios: { page: "https://apps.apple.com/app/id6839916909", web: "https://apps.apple.com/app/id6839916909" },
        default: {
          page: "market://details?id=com.mesita.consumer",
          web: "https://play.google.com/store/apps/details?id=com.mesita.consumer",
        },
      })
    : Platform.select({
        ios: { page: "itms-beta://", web: "https://apps.apple.com/app/testflight/id899247664" },
        default: { page: EXPO_BUILDS, web: EXPO_BUILDS },
      });

/** The store's page, else its https twin; a phone that opens neither says
 *  so (openExternal's alert) and stays on this screen. */
function openStore(): Promise<void> {
  return Linking.openURL(STORE.page).then(
    () => undefined,
    () => openExternal(STORE.web).then(() => undefined),
  );
}

/** Apply the waiting update. Never a loop: the same update is tried once, and
 *  after one crashed on launch the store is the only way. */
export async function applyUpdate(): Promise<"reloading" | "failed" | "store"> {
  if (!Updates.isEnabled || Updates.isEmergencyLaunch) return "store";
  try {
    const found = await Updates.checkForUpdateAsync();
    if (!found.isAvailable) return "store";
    // No id to remember is no way to try it only once: the store, never a loop.
    const id = String((found.manifest as { id?: unknown } | undefined)?.id ?? "");
    if (!id || (await plain.get(TRIED)) === id) return "store";
    await Updates.fetchUpdateAsync();
    await plain.set(TRIED, id);
    await Updates.reloadAsync();
    return "reloading";
  } catch {
    return "failed";
  }
}

export function UpdateScreen() {
  const [state, setState] = useState<UpdateState>("downloading");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void applyUpdate().then((end) => {
      if (live && end !== "reloading") setState(end);
    });
    return () => {
      live = false;
    };
  }, [tries]);
  const retry = () => {
    setState("downloading");
    setTries((n) => n + 1);
  };
  return <UpdateView state={state} onRetry={retry} onStore={() => void openStore()} />;
}

const WORDS: Record<UpdateState, string> = {
  downloading: "app.update.downloading",
  failed: "app.update.failed",
  store: "app.update.store",
};

export function UpdateView(props: { state: UpdateState; onRetry: () => void; onStore: () => void }) {
  const t = useT();
  const { state, onRetry, onStore } = props;
  return (
    <Screen center>
      <Text role="title">{t("signIn.label.updateMesita")}</Text>
      <Text tone="muted">{t(WORDS[state])}</Text>
      {state === "failed" ? <Button label={t("app.label.tryAgain")} onPress={onRetry} /> : null}
      {state === "downloading" ? null : (
        <Button kind={state === "failed" ? "secondary" : "primary"} label={t("signIn.label.openTheStore")} onPress={onStore} />
      )}
    </Screen>
  );
}
