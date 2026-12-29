"use client";

import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { browserSupabase } from "@/lib/supabase/browser";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton } from "../modal/parts";
import { PINK_BUTTON } from "../pitch/look";

// AN INVESTOR WRITES TO MESITA (MESITA-7543; a window since MESITA-8114): the
// raise, said as coming ("we will soon raise", never "we are raising";
// MESITA-7693), who we are (MESITA-7569) and the form: name, email, fund
// (optional) and notes, sent to consumer-contact-send with
// `topic: "investor"` (one `investor` report on Admin › Reports). The notes
// are required, because a report keeps its note. What was typed stays while
// the window is closed. On a small phone the sheet scrolls.

const R = "guest.apps.investors.raise";
const LABEL =
  "flex flex-col gap-2 text-[15px] leading-5 font-semibold text-ds-ink";
const FIELD =
  "w-full rounded-ds-md border border-ds-faint bg-ds-paper px-4 text-[17px] font-normal text-ds-ink outline-none focus-visible:border-ds-ink focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ds-ink";

export function InvestorContactDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [firm, setFirm] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const close = () => {
    if (sentTo) {
      setName("");
      setEmail("");
      setFirm("");
      setNotes("");
      setSentTo(null);
    }
    setError(null);
    onClose();
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const to = email.trim();
    if (!name.trim()) return setError(t(`${R}.needName`));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))
      return setError(t("guest.contact.badEmail"));
    if (!notes.trim()) return setError(t("guest.contact.empty"));
    setError(null);
    setBusy(true);
    try {
      await invokeOpenEF(browserSupabase(), "consumer-contact-send", {
        topic: "investor",
        name: name.trim(),
        email: to,
        firm: firm.trim(),
        message: notes.trim(),
      });
      setSentTo(to);
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      setError(
        code === "email"
          ? t("guest.contact.badEmail")
          : code === "message"
            ? t("guest.contact.empty")
            : code === "limit"
              ? t("guest.contact.limit")
              : t("guest.contact.failed"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalDialog
      open={open}
      onClose={close}
      ariaLabel={t(`${R}.title`)}
      fit
      wide
    >
      <CloseButton onClick={close} />
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto overscroll-contain p-6 sm:p-10">
        <div>
          <h2 className="pr-10 text-[26px] leading-8 font-bold tracking-[-0.022em] text-balance">
            {t(`${R}.title`)}
          </h2>
          <p className="text-ds-muted mt-2 text-[17px] leading-6 text-pretty">
            {t(`${R}.line`)}
          </p>
        </div>
        {sentTo ? (
          <div
            className="rounded-ds-lg bg-ds-page flex items-center gap-4 p-5"
            role="status"
            data-investors-sent
          >
            <span className="bg-ds-ink text-ds-on-dark flex size-11 shrink-0 items-center justify-center rounded-full">
              <Check aria-hidden className="size-6" strokeWidth={2.5} />
            </span>
            <div className="min-w-0">
              <p className="text-[17px] leading-[22px] font-semibold">
                {t(`${R}.sent`)}
              </p>
              <p className="text-ds-muted text-[15px] leading-5 break-words">
                {t(`${R}.sentLine`, { email: sentTo })}
              </p>
            </div>
          </div>
        ) : (
          <form
            onSubmit={send}
            noValidate
            className="flex flex-col gap-4"
            data-investors-form
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={LABEL}>
                {t(`${R}.name`)}
                <input
                  className={`${FIELD} h-[52px]`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  required
                />
              </label>
              <label className={LABEL}>
                {t(`${R}.email`)}
                <input
                  className={`${FIELD} h-[52px]`}
                  type="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </label>
              <label className={`${LABEL} sm:col-span-2`}>
                {t(`${R}.firm`)}
                <input
                  className={`${FIELD} h-[52px]`}
                  value={firm}
                  onChange={(e) => setFirm(e.target.value)}
                  autoComplete="off"
                  maxLength={120}
                />
              </label>
            </div>
            <label className={LABEL}>
              {t(`${R}.notes`)}
              <textarea
                className={`${FIELD} min-h-[116px] resize-none py-3 leading-[22px]`}
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={850}
                required
              />
            </label>
            {error ? (
              <p
                role="alert"
                className="rounded-ds-md bg-ds-status-red text-ds-status-red-ink px-4 py-3 text-[15px] font-semibold"
              >
                {error}
              </p>
            ) : null}
            <div className="flex">
              <button
                type="submit"
                disabled={busy}
                className={`${PINK_BUTTON} w-full disabled:opacity-60`}
                data-investors-send
              >
                {busy ? t(`${R}.sending`) : t(`${R}.send`)}
              </button>
            </div>
          </form>
        )}
      </div>
    </LocalDialog>
  );
}
