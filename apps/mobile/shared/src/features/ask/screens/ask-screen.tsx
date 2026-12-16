import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Image } from "expo-image";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { useActiveLocation } from "@/features/discovery";
import { errorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, space, text } from "@/theme";

import { ask, sendProposal, type AskPlace, type AskProposal, type AskTurn } from "../api";
import { ProposalCard, type ProposalState } from "../components/proposal-card";

type Line = {
  id: string;
  role: "user" | "assistant";
  content: string;
  places: AskPlace[];
  proposal: AskProposal | null;
  state: ProposalState;
};

const line = (role: Line["role"], content: string, more: Partial<Line> = {}): Line => ({
  id: Crypto.randomUUID(),
  role,
  content,
  places: [],
  proposal: null,
  state: { kind: "open" },
  ...more,
});

/** What the model rereads. A card that was sent says so, so the next answer
 *  knows the table is asked for. */
const turnsOf = (lines: readonly Line[]): AskTurn[] =>
  lines.flatMap((l) => [
    { role: l.role, content: l.content },
    ...(l.state.kind === "sent" ? [{ role: "user" as const, content: "(I tapped the button on that card. It was sent.)" }] : []),
  ]);

/** Before the first question: three to tap. */
function Examples({ disabled, onPick }: { disabled: boolean; onPick: (words: string) => void }) {
  const t = useT();
  return (["near", "table", "mine"] as const).map((key) => (
    <Pressable key={key} accessibilityRole="button" disabled={disabled} onPress={() => onPick(t(`search.ask.try.${key}`))} style={({ pressed }) => [styles.example, pressed && pressedStyle]}>
      <Text role="small">{t(`search.ask.try.${key}`)}</Text>
    </Pressable>
  ));
}

/** ASK AI (MESITA-7163): the guest writes, Mesita finds a place, checks a time
 *  and puts a table on a card; only the card's button sends it. */
export function AskScreen({ onPlace, onReservation }: { onPlace: (id: string) => void; onReservation: (id: string) => void }) {
  const t = useT();
  const { location } = useActiveLocation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  // Leaving the page ends the question.
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => () => leaving.current?.abort(), []);

  const patch = (id: string, state: ProposalState) => setLines((all) => all.map((l) => (l.id === id ? { ...l, state } : l)));
  const sending = lines.some((l) => l.state.kind === "sending");
  const busy = waiting || sending;

  const send = async (words: string) => {
    const query = words.trim();
    if (query.length < 2 || busy) return;
    const before = lines;
    const mine = line("user", query);
    setLines([...before, mine]);
    setDraft("");
    setWrong(null);
    setWaiting(true);
    const abort = new AbortController();
    leaving.current = abort;
    try {
      const seen = [...new Set(before.flatMap((l) => l.places.map((p) => p.id)))];
      const got = await ask({ query, history: turnsOf(before), at: location ?? null, seen }, abort.signal);
      setLines([...before, mine, line("assistant", got.answer, { places: got.places, proposal: got.proposal })]);
    } catch (err) {
      if (abort.signal.aborted) return;
      // The words go back to the field, so the guest sends them again.
      setLines(before);
      setDraft(query);
      setWrong(errorCopy(err, false).message);
    } finally {
      if (!abort.signal.aborted) setWaiting(false);
    }
  };

  const confirm = async (l: Line) => {
    if (!l.proposal || busy || l.state.kind === "sent") return;
    patch(l.id, { kind: "sending" });
    try {
      const reservationId = await sendProposal(l.proposal, l.id);
      patch(l.id, { kind: "sent", reservationId });
      void queryClient.invalidateQueries({ queryKey: ["reservations"] });
    } catch (err) {
      patch(l.id, { kind: "failed", message: errorCopy(err, false).message });
    }
  };

  const last = [...lines].reverse().find((l) => l.proposal)?.id;
  const under = keyboard > 0 ? keyboard + (Platform.OS === "android" ? insets.bottom : 0) : insets.bottom;
  const ready = draft.trim().length >= 2 && !busy;

  return (
    <View style={[styles.page, { paddingBottom: under }]}>
      <ScrollView
        ref={scroller}
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={styles.thread}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}
      >
        <Text role="note">{t("search.ask.hello")}</Text>
        {lines.length === 0 ? <Examples disabled={busy} onPick={(words) => void send(words)} /> : null}
        {lines.map((l) =>
          l.role === "user" ? (
            <View key={l.id} style={styles.mine}>
              <Text role="note" tone="onInk">{l.content}</Text>
            </View>
          ) : (
            <View key={l.id} style={styles.answer}>
              <Text role="note" selectable>{l.content}</Text>
              {l.places.map((p) => (
                <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} onPress={() => onPlace(p.id)} style={({ pressed }) => [styles.place, pressed && pressedStyle]}>
                  <Image source={p.photo} style={styles.photo} contentFit="cover" accessible={false} />
                  <View style={styles.words}>
                    <Text role="label" numberOfLines={1}>{p.name}</Text>
                    {p.address ? <Text role="caption" tone="muted" numberOfLines={1}>{p.address}</Text> : null}
                  </View>
                  <Icon name="chevron-right" size={16} color={colors.muted} />
                </Pressable>
              ))}
              {l.proposal ? <ProposalCard proposal={l.proposal} state={l.state} live={l.id === last} onSend={() => void confirm(l)} onOpen={onReservation} /> : null}
            </View>
          ),
        )}
        {waiting ? (
          <View style={styles.waiting} accessible accessibilityLabel={t("search.ask.thinking")}>
            <Spinner />
          </View>
        ) : null}
        {wrong ? <Text role="small" tone="danger" accessibilityRole="alert">{wrong}</Text> : null}
      </ScrollView>
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={t("search.ask.placeholder")}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={1000}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.field}
          testID="ask-field"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("search.ask.send")}
          accessibilityState={{ disabled: !ready, busy }}
          disabled={!ready}
          onPress={() => void send(draft)}
          testID="ask-send"
          style={({ pressed }) => [styles.send, !ready && { opacity: disabledOpacity }, pressed && pressedStyle]}
        >
          <Icon name="arrow-up" size={20} strokeWidth={2.25} color={colors.onInk} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  thread: { gap: space.lg, padding: space.lg },
  example: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.fill },
  mine: { alignSelf: "flex-end", maxWidth: "85%", paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.xl, backgroundColor: colors.ink },
  answer: { gap: space.md },
  place: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm, paddingRight: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  photo: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bone },
  words: { flex: 1, minWidth: 0 },
  waiting: { alignSelf: "flex-start" },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  // letterSpacing 0 on purpose: iOS reuses a text field's native view (MESITA-6335).
  field: { flex: 1, minHeight: 44, maxHeight: 132, paddingHorizontal: space.lg, paddingTop: 12, paddingBottom: 12, borderRadius: radius.xl, backgroundColor: colors.fill, color: colors.ink, fontSize: text.body.fontSize, letterSpacing: 0 },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.ink },
});
