import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { day } from "../monitor/model";
import { TableFoot } from "../monitor/monitor-page";
import { listNotices, NOTICE_MAX, noticeError, noticeLength, noticeText, sendNotice } from "./api";

/** The sent list's key, for the page's pull to refresh. */
export const noticesKey = (guestId: string | null, placeId: string) => ["business", "notices", guestId, placeId] as const;

/** Loyalty › Notifications (the web's NoticesCard, MESITA-8067): one short
 *  line to the guests who hold the card, sent after a confirm that names how
 *  many get it, and what the place sent. A refusal leaves the words as typed
 *  and says why. A viewer reads the list and sends nothing. */
export function NoticesView({ placeId, holders, canEdit, t, lng }: { placeId: string; holders: number; canEdit: boolean; t: BusinessT; lng: string }) {
  const { guestId } = useSession();
  const client = useQueryClient();
  const [words, setWords] = useState("");
  // One id a Send: a second press, or a retry after a lost answer, sends once.
  const [sendId, setSendId] = useState(() => Crypto.randomUUID());
  const [said, setSaid] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: noticesKey(guestId, placeId),
    queryFn: ({ pageParam, signal }) => listNotices(placeId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const send = useMutation({
    mutationFn: () => sendNotice(placeId, sendId, noticeText(words)),
    onSuccess: (sent) => {
      setSaid(t("rewards.notices.sent", { n: sent.recipients }));
      setWords("");
      setSendId(Crypto.randomUUID());
      void client.invalidateQueries({ queryKey: noticesKey(guestId, placeId) });
    },
  });
  const length = noticeLength(words);
  const ready = canEdit && length >= 1 && length <= NOTICE_MAX && holders > 0;
  const ask = () =>
    Alert.alert(t("rewards.notices.confirmTitle", { n: holders }), noticeText(words), [
      { text: t("common.label.cancel"), style: "cancel" },
      { text: t("rewards.notices.send"), onPress: () => send.mutate() },
    ]);
  const rows = [...new Map((list.data?.pages.flatMap((p) => p.rows) ?? []).map((n) => [n.id, n])).values()];
  const timezone = list.data?.pages[0]?.timezone ?? "America/Monterrey";
  return (
    <>
      <PlainCard title={t("rewards.notices.title")} sub={t(holders > 0 ? "rewards.notices.sub" : "rewards.notices.error.no_holders", { n: holders })}>
        <FreeRow style={styles.write}>
          <Field
            label={t("rewards.notices.title")}
            value={words}
            multiline
            editable={canEdit && !send.isPending}
            placeholder={t("rewards.notices.placeholder")}
            onChangeText={(next) => {
              setWords(next);
              setSaid(null);
              send.reset();
            }}
          />
          <Text role="voucherNote" tone={length > NOTICE_MAX ? "danger" : "muted"} style={styles.num}>
            {t("rewards.notices.count", { n: length, max: NOTICE_MAX })}
          </Text>
          {send.isError ? <ErrorLine text={noticeError(t, send.error)} /> : null}
          {said ? (
            <Text role="small" accessibilityLiveRegion="polite">
              {said}
            </Text>
          ) : null}
          {canEdit ? (
            <Button label={t("rewards.notices.send")} busy={send.isPending} disabled={!ready} onPress={ask} />
          ) : (
            <Text role="voucherNote" tone="muted">
              {t("rewards.notices.error.viewer_only")}
            </Text>
          )}
        </FreeRow>
      </PlainCard>
      <PlainCard title={t("rewards.notices.sentTitle")} sub={t("rewards.notices.sentSub")}>
        {!list.data ? (
          <FreeRow style={styles.wait}>
            {list.isError ? (
              <>
                <Text role="strong">{t("rewards.notices.listError")}</Text>
                <ErrorLine text={noticeError(t, list.error)} />
                <View style={styles.start}>
                  <Pill label={t("common.label.tryAgain")} onPress={() => void list.refetch()} />
                </View>
              </>
            ) : (
              <Text role="small" tone="muted">
                {t("common.label.loading")}
              </Text>
            )}
          </FreeRow>
        ) : rows.length === 0 ? (
          <FreeRow style={styles.wait}>
            <Text role="small" tone="muted">
              {t("rewards.notices.none")}
            </Text>
          </FreeRow>
        ) : (
          <>
            {rows.map((n) => (
              <FreeRow key={n.id} style={styles.row}>
                <Text role="rowText">{n.body}</Text>
                <Text role="voucherNote" tone="muted">
                  {t("rewards.notices.rowMeta", { when: day(n.at, timezone, lng), n: n.recipients })}
                </Text>
              </FreeRow>
            ))}
            <TableFoot
              t={t}
              shown={rows.length}
              total={list.hasNextPage ? null : rows.length}
              more={list.hasNextPage}
              busy={list.isFetchingNextPage}
              error={list.isFetchNextPageError ? noticeError(t, list.error) : null}
              onOlder={() => void list.fetchNextPage()}
            />
          </>
        )}
      </PlainCard>
    </>
  );
}

const styles = StyleSheet.create({
  write: { gap: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  wait: { gap: space.sm },
  start: { alignItems: "flex-start" },
  row: { gap: space.xs },
});
