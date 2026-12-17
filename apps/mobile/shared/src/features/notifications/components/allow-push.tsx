import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Linking } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";

import { askForPush, pushPermission, usePhoneLanguages, type PushPermission } from "../push";

const permissionKey = ["push-permission"] as const;

/** Where this phone stands, read again whenever the app comes back to the
 *  front (from Settings). Undefined until it is read. */
export function usePushPermission(): PushPermission | undefined {
  return useQuery({ queryKey: permissionKey, queryFn: () => pushPermission(), staleTime: 0 }).data;
}

/** TURN NOTIFICATIONS ON: "Allow notifications" while the phone can still
 *  ask; nothing once they are on; after a no, a line and the phone's Settings
 *  (MESITA-5992). On Notifications and on Reserve (Pato, 2026-12-17,
 *  MESITA-7256). The one button that asks (MESITA-5626, ../push.ts), which
 *  reports its own failure with a code. */
export function AllowPush() {
  const t = useT();
  const client = useQueryClient();
  const languages = usePhoneLanguages();
  const permission = usePushPermission();
  if (!permission || permission === "granted") return null;
  if (permission === "settings") {
    return (
      <>
        <Text role="small" tone="muted">{t("me.notifications.off")}</Text>
        <Button kind="grey" label={t("me.notifications.openSettings")} onPress={() => void Linking.openSettings()} />
      </>
    );
  }
  const allow = () => void askForPush(languages).then((next) => client.setQueryData(permissionKey, next));
  return <Button kind="grey" label={t("me.notifications.allow")} onPress={allow} />;
}
