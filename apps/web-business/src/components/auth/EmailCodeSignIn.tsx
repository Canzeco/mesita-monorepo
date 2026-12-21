"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";

// Sign in with an emailed code (MESITA-7565, Pato 2026-12-20: "enable email
// auth in supabase, not only google"). Two steps on one form: the email,
// then the 8-digit code Supabase Auth mails (mailer_otp_length). A code,
// never a password or a link: the code proves the inbox, which is what the
// Business door trusts (isBusinessAccount). A new email makes the account;
// business-identity-get then makes the guest row and takes its invites.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_LENGTH = 8;
const FIELD_CLASS =
  "border-border bg-background focus:border-foreground h-13 w-full rounded-full border px-5 text-ds-callout outline-none transition";

export function EmailCodeSignIn() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (to: string) => {
    setPending(true);
    setError(null);
    const { error: sendError } = await createBrowserSupabase().auth.signInWithOtp({
      email: to,
      options: { shouldCreateUser: true },
    });
    setPending(false);
    if (sendError) {
      // Supabase's own words go to the console, never to the owner.
      console.error("[signin] signInWithOtp failed", { status: sendError.status, message: sendError.message });
      setError(t(sendError.status === 429 ? "signin.email.tooMany" : "signin.email.sendFailed"));
      return;
    }
    setSentTo(to);
    setCode("");
  };

  const onEmail = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!EMAIL.test(to)) {
      setError(t("signin.email.badEmail"));
      return;
    }
    await send(to);
  };

  const onCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!sentTo) return;
    const token = code.replace(/\D/g, "");
    if (token.length !== CODE_LENGTH) {
      setError(t("signin.email.badCode"));
      return;
    }
    setPending(true);
    setError(null);
    const { error: verifyError } = await createBrowserSupabase().auth.verifyOtp({ email: sentTo, token, type: "email" });
    if (verifyError) {
      console.error("[signin] verifyOtp failed", { status: verifyError.status, message: verifyError.message });
      setError(t("signin.email.wrongCode"));
      setPending(false);
      return;
    }
    // The session cookie is written; the server hop (a route handler, so a
    // full load, not a router push) routes like Google's.
    window.location.assign(new URL("/auth/email", window.location.origin).href);
  };

  const errorBox = error && (
    <p role="alert" className={`${ERROR_BOX_CLASS} w-full text-ds-subhead leading-relaxed`}>
      {error}
    </p>
  );

  if (!sentTo) {
    return (
      <form onSubmit={onEmail} className="flex w-full flex-col gap-3" noValidate>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("signin.email.placeholder")}
          aria-label={t("signin.email.label")}
          className={FIELD_CLASS}
        />
        {errorBox}
        <button
          type="submit"
          disabled={pending}
          className="border-border hover:bg-muted flex h-13 w-full items-center justify-center gap-2 rounded-full border text-ds-callout font-semibold transition disabled:opacity-60"
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("signin.email.send")}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onCode} className="flex w-full flex-col gap-3" noValidate>
      <p className="text-muted-foreground text-ds-subhead leading-relaxed">{t("signin.email.sent", { email: sentTo })}</p>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
        placeholder={t("signin.email.codePlaceholder")}
        aria-label={t("signin.email.codeLabel")}
        className={`${FIELD_CLASS} tracking-[0.3em]`}
        autoFocus
      />
      {errorBox}
      <button
        type="submit"
        disabled={pending}
        className="bg-foreground text-background flex h-13 w-full items-center justify-center gap-2 rounded-full text-ds-callout font-semibold transition hover:opacity-90 disabled:opacity-60"
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        {t("signin.email.verify")}
      </button>
      <div className="text-muted-foreground flex gap-5 text-ds-subhead">
        <button type="button" disabled={pending} onClick={() => send(sentTo)} className="hover:text-foreground min-h-11">
          {t("signin.email.resend")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setSentTo(null);
            setError(null);
          }}
          className="hover:text-foreground min-h-11"
        >
          {t("signin.email.otherEmail")}
        </button>
      </div>
    </form>
  );
}
