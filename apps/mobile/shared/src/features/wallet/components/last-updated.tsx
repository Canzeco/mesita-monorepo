import { StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";

type Read = { isError: boolean; fetchStatus: "fetching" | "paused" | "idle" };

/** Reading again did not work: it failed, or the phone is offline, where the
 *  read waits and never fails. */
export const notRefreshed = (read: Read): boolean => read.isError || read.fetchStatus === "paused";

/** What is shown is the last thing read, and when that was. */
export function LastUpdated({ at }: { at: number }) {
  const t = useT();
  const locale = useLocale();
  return <Text role="small" tone="muted" style={styles.centered}>{t("pay.wallet.lastUpdated", { time: new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) })}</Text>;
}

const styles = StyleSheet.create({ centered: { textAlign: "center" } });
