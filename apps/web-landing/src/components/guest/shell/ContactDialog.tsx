"use client";

import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";

import { useT } from "@/i18n/useT";
import { EFError, invokeOpenEF } from "@/lib/api/_invoke";
import { browserSupabase } from "@/lib/supabase/browser";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton } from "../modal/parts";

// CONTACT (MESITA-7445, Pato 2026-12-18: "in admin also add some contact view
// in revisions"): the top bar's pink Contact opens this form, not an email.
// Name (optional), email and message go to consumer-contact-send, which
// stores one report, category `contact`, for Admin › Reports. Sent, the sheet
// says where the answer will arrive. Nobody signs in.

const FIELD =
  "w-full rounded-xl border border-[#dcdcd8] bg-white px-3.5 text-[15px] text-[#171717] outline-none placeholder:text-[#8a8a8a] focus-visible:border-[#ff5c97] focus-visible:ring-2 focus-visible:ring-[#ff5c97]/30";

const MESSAGE_MAX = 1000;

export function ContactDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const close = () => {
    if (sentTo) {
      setName("");
      setEmail("");
      setMessage("");
      setSentTo(null);
    }
    setError(null);
    onClose();
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const to = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return setError(t("guest.contact.badEmail"));
    if (!message.trim()) return setError(t("guest.contact.empty"));
    setError(null);
    setBusy(true);
    try {
      await invokeOpenEF(browserSupabase(), "consumer-contact-send", { name: name.trim(), email: to, message: message.trim() });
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
    <LocalDialog open={open} onClose={close} ariaLabel={t("guest.contact.title")}>
      <CloseButton onClick={close} />
      {sentTo ? (
        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="status" data-contact-sent>
          <span className="flex size-14 items-center justify-center rounded-full bg-[#ff5c97] text-[#191116]">
            <Check aria-hidden className="size-7" strokeWidth={2.8} />
          </span>
          <p className="text-[22px] leading-[26px] font-extrabold tracking-[-0.02em]">{t("guest.contact.sent")}</p>
          <p className="text-[15px] leading-[22px] break-words text-[#5c5c5c]">{t("guest.contact.sentLine", { email: sentTo })}</p>
        </div>
      ) : (
        <form onSubmit={send} noValidate className="flex flex-col gap-3 p-6" data-contact-form>
          <div className="flex flex-col gap-1.5 pr-10 pb-1">
            <p className="text-[22px] leading-[26px] font-extrabold tracking-[-0.02em]">{t("guest.contact.title")}</p>
            <p className="text-[15px] leading-[22px] text-[#5c5c5c]">{t("guest.contact.line")}</p>
          </div>
          <input
            className={`${FIELD} h-12`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("guest.contact.name")}
            aria-label={t("guest.contact.name")}
            autoComplete="name"
            maxLength={120}
          />
          <input
            className={`${FIELD} h-12`}
            type="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("guest.contact.email")}
            aria-label={t("guest.contact.email")}
            autoComplete="email"
            maxLength={254}
            required
          />
          <textarea
            className={`${FIELD} min-h-[132px] resize-none py-3 leading-[22px]`}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("guest.contact.message")}
            aria-label={t("guest.contact.message")}
            maxLength={MESSAGE_MAX}
            required
          />
          {error ? (
            <p role="alert" className="text-[13.5px] font-semibold text-[#b3131f]">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="mt-1 flex h-12 items-center justify-center rounded-full bg-[#ff5c97] text-base font-bold text-[#191116] transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#191116] focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {busy ? t("guest.contact.sending") : t("guest.contact.send")}
          </button>
        </form>
      )}
    </LocalDialog>
  );
}
