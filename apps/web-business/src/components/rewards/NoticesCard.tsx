"use client";

// Loyalty › Notifications (MESITA-8067). A place writes one short line and
// sends it to the guests who hold its card; under it, what it sent. One write:
// Send, after a confirm that names how many guests get it. A refusal leaves
// the words as typed and says why. A viewer reads the list and sends nothing.

import { useId, useState } from "react";
import { TableFoot } from "@/components/place-manage/MonitorFrame";
import { PlainCard, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { Card, CARD_TITLE_CLASS, LoadFailed } from "@/components/shell/Page";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import type { Result } from "@/lib/api/core";
import { listNotices, sendNotice } from "@/lib/api/notices";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import { NOTICE_MAX, noticeError, noticeLength, noticeText, type Notice, type NoticesPage } from "@/lib/notices";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export function NoticesCard({ placeId, holders, first, canEdit }: { placeId: string; holders: number; first: Result<NoticesPage>; canEdit: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const field = useId();
  const [words, setWords] = useState("");
  // One id a Send: a second press, or a retry after a lost answer, sends once.
  const [sendId, setSendId] = useState(() => crypto.randomUUID());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [list, setList] = useState<NoticesPage | null>(first.ok ? first.data : null);
  const [listError, setListError] = useState<string | null>(first.ok ? null : noticeError(t, first.code));
  const [reading, setReading] = useState(false);

  const length = noticeLength(words);
  const ready = canEdit && length >= 1 && length <= NOTICE_MAX && holders > 0;

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(sendNotice(placeId, sendId, noticeText(words)));
    setBusy(false);
    setAsking(false);
    if (!r.ok) return setError(noticeError(t, r.code));
    const sent: Notice = r.data;
    setList((now) => ({ rows: [sent, ...(now?.rows ?? []).filter((n) => n.id !== sent.id)], next: now?.next ?? null, timezone: now?.timezone ?? "America/Monterrey" }));
    setSaid(t("rewards.notices.sent", { n: sent.recipients }));
    setWords("");
    setSendId(crypto.randomUUID());
  }

  async function read(before: string | null) {
    if (reading) return;
    setReading(true);
    setListError(null);
    const r = await attempt(listNotices(placeId, before));
    if (r.ok) {
      setList((now) => {
        const seen = new Set((before ? now?.rows : null)?.map((n) => n.id));
        return { rows: [...(before ? (now?.rows ?? []) : []), ...r.data.rows.filter((n) => !seen.has(n.id))], next: r.data.next, timezone: r.data.timezone };
      });
    } else setListError(noticeError(t, r.code));
    setReading(false);
  }

  return (
    <>
      <Card>
        <label htmlFor={field} className={CARD_TITLE_CLASS}>
          {t("rewards.notices.title")}
        </label>
        <p className="text-ds-muted text-ds-subhead mt-ds-xs">{t(holders > 0 ? "rewards.notices.sub" : "rewards.notices.error.no_holders", { n: holders })}</p>
        <textarea
          id={field}
          value={words}
          rows={3}
          disabled={!canEdit || busy}
          placeholder={t("rewards.notices.placeholder")}
          onChange={(e) => {
            setWords(e.target.value);
            setError(null);
            setSaid(null);
          }}
          className={cn(INPUT_BASE, "mt-ds-lg p-ds-md resize-none")}
        />
        <p className={cn("text-ds-footnote mt-ds-xs tabular-nums", length > NOTICE_MAX ? "text-ds-danger" : "text-ds-muted")} aria-live="polite">
          {t("rewards.notices.count", { n: length, max: NOTICE_MAX })}
        </p>
        {error ? (
          <p role="alert" className={cn(ERROR_BOX_CLASS, "mt-ds-md")}>
            {error}
          </p>
        ) : null}
        {said ? (
          <p role="status" className="text-ds-subhead mt-ds-md">
            {said}
          </p>
        ) : null}
        {canEdit ? (
          <button
            type="button"
            onClick={() => setAsking(true)}
            disabled={!ready || busy}
            // The page's one main action: the system's pink capsule.
            className={cn("bg-ds-tint text-ds-on-tint h-ds-size-button rounded-ds-full px-ds-2xl text-ds-headline mt-ds-lg inline-flex w-full items-center justify-center font-semibold transition hover:opacity-90 disabled:opacity-ds-disabled sm:w-auto", FOCUS_RING_CLASS)}
          >
            {t("rewards.notices.send")}
          </button>
        ) : (
          <p className="text-ds-muted text-ds-footnote mt-ds-md">{t("rewards.notices.error.viewer_only")}</p>
        )}
      </Card>

      <PlainCard title={t("rewards.notices.sentTitle")} sub={t("rewards.notices.sentSub")}>
        {!list ? (
          <div className="px-4 pb-5 sm:px-6">
            <LoadFailed inline title={t("rewards.notices.listError")} message={listError} onRetry={() => read(null)} />
          </div>
        ) : list.rows.length === 0 ? (
          <p className="border-hairline text-ds-muted text-ds-subhead border-t px-6 py-8 text-center">{t("rewards.notices.none")}</p>
        ) : (
          <>
            <ul className="divide-hairline border-hairline divide-y border-t">
              {list.rows.map((n) => (
                <li key={n.id} className={cn(ROW_PAD, "text-ds-subhead")}>
                  <p className="break-words">{n.body}</p>
                  <p className="text-ds-muted text-ds-footnote">{t("rewards.notices.rowMeta", { when: day(n.at, list.timezone, language), n: n.recipients })}</p>
                </li>
              ))}
            </ul>
            <TableFoot shown={list.rows.length} total={list.next === null ? list.rows.length : null} more={list.next !== null} busy={reading} error={listError} onOlder={() => read(list.next)} />
          </>
        )}
      </PlainCard>

      <ConfirmDialog
        open={asking}
        title={t("rewards.notices.confirmTitle", { n: holders })}
        body={<p className="break-words">{noticeText(words)}</p>}
        confirmLabel={t("rewards.notices.send")}
        busy={busy}
        onConfirm={send}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
