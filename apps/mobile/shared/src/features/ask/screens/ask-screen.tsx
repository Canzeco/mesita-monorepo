import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Redirect, Stack } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HeaderButton } from "@/components/header";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { useActiveLocation, useOpenAround } from "@/features/discovery";
import { PLAN_KEY } from "@/features/reservations";
import { errorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { MEMO_OPEN } from "@/lib/memo-open";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, shadow, space, text } from "@/theme";
import { DS } from "@/generated/design-system";

import { ask, sendProposal, type AskPlace, type AskProposal, type AskTurn } from "../api";
import { BigPlace, PlaceRows } from "../components/memo-places";
import { MemoStart } from "../components/memo-start";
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

/** MEMO (MESITA-7163): the guest writes, Memo finds a place, checks a time
 *  and puts a table on a card; only the card's button sends it. Its look is
 *  the web's MemoPanel (MESITA-7184). */
type AskNav = {
  onPlace: (id: string) => void;
  onReserve: (id: string) => void;
  onReservation: (id: string) => void;
};

/** Closed (MESITA-7217), an old link to the chat lands on Search. */
export function AskScreen(nav: AskNav) {
  return MEMO_OPEN ? <AskOpen {...nav} /> : <Redirect href="/search" />;
}

function AskOpen({ onPlace, onReserve, onReservation }: AskNav) {
  const t = useT();
  const { location } = useActiveLocation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const near = useOpenAround();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where the last question starts, and the thread's window on it.
  const askedAt = useRef(0);
  const seenHeight = useRef(0);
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
      void queryClient.invalidateQueries({ queryKey: PLAN_KEY });
    } catch (err) {
      patch(l.id, { kind: "failed", message: errorCopy(err, false).message });
    }
  };

  const startOver = () => {
    leaving.current?.abort();
    setLines([]);
    setDraft("");
    setWrong(null);
    setWaiting(false);
  };

  /** An answer reads from its question down, so a tall card never pushes
   *  Memo's words off the top; an error is at the foot. */
  const follow = (height: number) => {
    if (lines.length === 0 && !wrong) return;
    const end = Math.max(0, height - seenHeight.current);
    scroller.current?.scrollTo({ y: wrong ? end : Math.min(end, Math.max(0, askedAt.current - space.md)), animated: true });
  };

  const lastAsked = lines.findLast((l) => l.role === "user")?.id;
  const last = [...lines].reverse().find((l) => l.proposal)?.id;
  const under = keyboard > 0 ? keyboard + (Platform.OS === "android" ? insets.bottom : 0) : insets.bottom;
  const ready = draft.trim().length >= 2 && !busy;

  return (
    <View style={[styles.page, { paddingBottom: under }]}>
      <Stack.Screen options={{ headerRight: lines.length > 0 && !sending ? () => <HeaderButton icon="plus" label={t("search.ask.again")} onPress={startOver} /> : undefined }} />
      <ScrollView
        ref={scroller}
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={styles.thread}
        onLayout={(e) => {
          seenHeight.current = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_, height) => follow(height)}
      >
        {lines.length === 0 ? <MemoStart near={near} disabled={busy} onPick={(words) => void send(words)} onOpen={onPlace} /> : null}
        {lines.map((l) =>
          l.role === "user" ? (
            <View
              key={l.id}
              style={styles.mine}
              onLayout={(e) => {
                if (l.id === lastAsked) askedAt.current = e.nativeEvent.layout.y;
              }}
            >
              <Text>{l.content}</Text>
            </View>
          ) : (
            <View key={l.id} style={styles.answer}>
              <Text selectable>{l.content}</Text>
              {/* With a table on its card, the places are only rows: one thing to tap. */}
              {l.places[0] && !l.proposal ? (
                <BigPlace place={l.places[0]} onOpen={() => onPlace(l.places[0].id)} onReserve={() => onReserve(l.places[0].id)} />
              ) : null}
              {l.places.length > (l.proposal ? 0 : 1) ? <PlaceRows places={l.proposal ? l.places : l.places.slice(1)} onOpen={onPlace} /> : null}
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
        <View style={styles.box}>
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
            <Icon name="arrow-up" size={20} strokeWidth={2.25} color={colors.onButtonMain} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  thread: { flexGrow: 1, gap: space.xl, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  // The guest's words: a grey bubble on the system's 16 corner, its tail corner the smallest (6).
  mine: { alignSelf: "flex-end", maxWidth: "80%", paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.lg, borderBottomRightRadius: radius.base, backgroundColor: colors.fill },
  answer: { gap: space.xl },
  waiting: { alignSelf: "flex-start" },
  composer: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  box: { flexDirection: "row", alignItems: "flex-end", gap: space.sm, paddingVertical: space.xs, paddingLeft: space.lg, paddingRight: space.xs, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.ringRest, backgroundColor: colors.paper, boxShadow: shadow.rest },
  // letterSpacing 0 on purpose: iOS reuses a text field's native view (MESITA-6335).
  field: { flex: 1, minHeight: DS.space.sizeRow, maxHeight: 132, paddingHorizontal: 0, paddingTop: space.md, paddingBottom: space.md, color: colors.ink, fontSize: text.base.fontSize, letterSpacing: 0 },
  // Send is the system's main action: a pink circle, the arrow dark on it.
  send: { width: DS.space.sizeRow, height: DS.space.sizeRow, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.buttonMain },
});
