import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";
import { colors, radius, space } from "@/theme";

import { bankFormReturned, startBankForm, type BankAccount } from "../bank-account";

/** What the card says, as catalog keys: it names what is paid. */
export type BankWords = {
  /** Bank payouts are closed. */
  closed: string;
  /** No bank account yet. */
  add: string;
  ready: string;
  /** Stripe cannot pay the one that was added. */
  check: string;
};

/** The bank account Mesita pays the guest in (MESITA-7132), on a
 *  Refund's ticket (MESITA-7131). While bank payouts are
 *  closed there is no button: the card says what happens once they open, with
 *  no date. Open, one button into Stripe's form: Add bank account, or Change
 *  account once one was added (never Remove). The form is an https page, so it
 *  opens in the browser sheet and comes back to `here` through the bounce page
 *  (@/lib/web-return); the bank account is read again when the sheet closes,
 *  however it closed. `failed`: the last payment did not reach this account. */
export function BankAccountCard({ account, failed = false, here, words, onReturn }: {
  account: BankAccount;
  failed?: boolean;
  here: string;
  words: BankWords;
  onReturn: () => void;
}) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stripe asked for an email and the account has none.
  const [askEmail, setAskEmail] = useState(false);
  const [email, setEmail] = useState("");
  const ready = account.ready && !failed;

  const start = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const end = await startBankForm(webReturnUrl(here), askEmail ? email.trim() : undefined);
    if (end.kind === "url") {
      await WebBrowser.openAuthSessionAsync(end.url, Linking.createURL(here)).catch(() => undefined);
      await bankFormReturned();
      onReturn();
    } else if (end.kind === "email") setAskEmail(true);
    // Closed since the page was read: the next read hides the button.
    else if (end.kind === "closed") onReturn();
    else setError(t(end.key));
    setPending(false);
  };

  const state: { key: string; tone: StatusTone } = ready
    ? { key: "bankAccount.ready", tone: "green" }
    : account.added
      ? { key: "bankAccount.check", tone: "amber" }
      : { key: "bankAccount.none", tone: "grey" };

  return (
    <View style={styles.card} testID="bank-card">
      <View style={styles.head}>
        <Text role="strong" style={styles.grow}>{t("bankAccount.title")}</Text>
        {account.open ? <StatusBox status={{ label: t(state.key), tone: state.tone }} /> : null}
      </View>
      {account.open ? (
        <>
          <Text role="small" tone="muted">{t(ready ? words.ready : account.added ? words.check : words.add)}</Text>
          {askEmail ? (
            <Field
              testID="bank-email"
              label={t("bankAccount.email")}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="done"
              onSubmitEditing={() => void start()}
            />
          ) : null}
          <Button
            testID="bank-button"
            kind={account.added ? "secondary" : "primary"}
            label={t(account.added ? "bankAccount.change" : "bankAccount.add")}
            busy={pending}
            disabled={askEmail && email.trim().length === 0}
            onPress={() => void start()}
          />
        </>
      ) : (
        <Text role="small" testID="bank-closed">{t(words.closed)}</Text>
      )}
      {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1 },
});
