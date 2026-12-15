import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, Share, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { displayPartnerCode, referralLink, type PartnerCode } from "../partners";

// The pieces the three Referrals tabs share (MESITA-6341).

/** Where the screen lives in the app; Stripe's hosted setup returns here. */
export const HERE = "/me/partners";

/** What a tab draws: the program on, off, or the standing unread. */
export type TabMode = "on" | "off" | "error";

export function day(iso: string | null | undefined, month: "short" | "long"): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return iso ?? "";
  return at.toLocaleDateString(guestTag(), { day: "numeric", month, year: "numeric" });
}

/** One tab's own scroll, pulled to read everything again. */
export function TabScroll({
  shown,
  refreshing,
  onRefresh,
  testID,
  children,
}: {
  shown: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  testID: string;
  children: ReactNode;
}) {
  // A hidden tab stays mounted, so a tap in progress survives a tab switch.
  return (
    <View style={shown ? parts.tab : parts.hidden} testID={testID}>
      <ScrollView
        contentContainerStyle={parts.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** A white box with its heading; `step` numbers it as Setup numbers its cards. */
export function Panel({
  title,
  step,
  action,
  testID,
  children,
}: {
  title?: string;
  step?: number;
  action?: ReactNode;
  testID?: string;
  children: ReactNode;
}) {
  return (
    <View style={parts.card} testID={testID}>
      {title ? (
        <View style={parts.head}>
          {step ? <StepMark n={step} /> : null}
          <Text role="strong" style={parts.grow}>{title}</Text>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function StepMark({ n }: { n: number }) {
  return (
    <View style={parts.stepMark}>
      <Text role="caption" tone="onInk">{n}</Text>
    </View>
  );
}

/** "Opening soon", while the program is off. */
export function SoonPill() {
  const t = useT();
  return (
    <View style={parts.soon} testID="partners-soon">
      <Text role="status">{t("mePartners.opening")}</Text>
    </View>
  );
}

/** A read that failed, with its Try again. */
export function FailedLine({ text, onRetry }: { text: string; onRetry: () => void }) {
  const t = useT();
  return (
    <View style={parts.between}>
      <Text role="small" tone="muted" style={parts.grow}>{text}</Text>
      <Button kind="secondary" pill label={t("mePartners.retry")} onPress={onRetry} />
    </View>
  );
}

/** One line of a plain list. */
export function Dot({ children }: { children: string }) {
  return (
    <View style={parts.dotRow}>
      <Text role="small" tone="muted">·</Text>
      <Text role="small" style={parts.grow}>{children}</Text>
    </View>
  );
}

/** The live code with Copy and Share: large with how long it works (Setup),
 *  or one compact row (Payouts). Copy sends the code itself; Share sends a
 *  line with the code and its link, mesita.ai/r/<CODE> (MESITA-6283), which
 *  opens Add a place with the code typed in the app, and the code with Copy
 *  code on the web. */
export function LiveCode({ code, compact = false }: { code: PartnerCode; compact?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  // Read once when the code shows: the page is not left open across an expiry.
  const [shownAt] = useState(() => Date.now());
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const copy = () =>
    void Clipboard.setStringAsync(code.code).then(
      () => setCopied(true),
      () => undefined,
    );
  // A closed share sheet is the guest's choice: silent.
  const share = () => void Share.share({ message: t("mePartners.shareText", { code: code.code, link: referralLink(code.code) }) }).catch(() => undefined);
  // In its renewal grace a code still works, but its old end is past: no date.
  const showExpiry = !compact && Date.parse(code.expires_at) > shownAt;

  return (
    <>
      <Text role={compact ? "strong" : "title"} selectable style={parts.code} testID={compact ? "partners-code-row" : "partners-code"}>
        {displayPartnerCode(code.code)}
      </Text>
      {showExpiry ? (
        <Text role="small" tone="muted">{t("mePartners.validUntil", { date: day(code.expires_at, "long") })}</Text>
      ) : null}
      <View style={parts.pair}>
        <View style={parts.grow}>
          <Button kind="secondary" pill icon={copied ? "check" : "copy"} label={copied ? t("mePartners.copied") : t("mePartners.copy")} onPress={copy} />
        </View>
        <View style={parts.grow}>
          <Button kind="secondary" pill icon="share-2" label={t("mePartners.share")} onPress={share} />
        </View>
      </View>
    </>
  );
}

export const parts = StyleSheet.create({
  tab: { flex: 1 },
  hidden: { display: "none" },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xl },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  pair: { flexDirection: "row", gap: space.sm },
  soon: { alignSelf: "flex-start", backgroundColor: colors.fill, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: space.xs },
  stepMark: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  dotRow: { flexDirection: "row", gap: space.sm },
  code: { letterSpacing: 1 },
  line: { borderTopWidth: 1, borderColor: colors.border, paddingTop: space.md, gap: space.xs },
  listBone: { height: 48 },
});
