"use client";

import { useState } from "react";
import { Spinner } from "@/components/shared";
import { apiUpdateConsumerProfile, type ConsumerProfile } from "@/lib/api/profile";
import { PROFILE_KEY, readCached, writeCached } from "@/lib/screen-cache";
import { OTP_LENGTH, otpErrorMessage } from "@/lib/phone-otp";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { ERROR_BOX_CLASS, INPUT_CLASS, PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import { useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { useT } from "@/i18n/useT";
import { Trans } from "react-i18next";

// VERIFY A PHONE (MESITA-5295, Pato 2026-11-30: "Google (ask for phone on
// onboarding, optional, verification)"). The profile already holds the
// number, Not verified. Auth texts a 6-digit code to it through the Twilio
// send-SMS hook (a "phone_change"), and the typed code makes it the
// account's number: Verified, and a way to sign in from then on. A number
// another account signs in with can't be verified here.

export function PhonePill({ verified }: { verified: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold",
        verified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900",
      )}
      data-phone-verified={verified ? "yes" : "no"}
    >
      {verified ? "Verified" : "Not verified"}
    </span>
  );
}

export function PhoneVerify({
  phone,
  onVerified,
  onCancel,
  cancelLabel = "Not now",
}: {
  /** The number to verify, "+52…", already saved on the profile. */
  phone: string;
  onVerified: () => void;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const getSupabase = useLazyBrowserSupabase();
  // MESITA-5758: the per-number refusal reads in the guest's language.
  const { active: language } = useGuestLanguage();
  const t = useT();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    setLoading(true);
    const { error: sendError } = await getSupabase().auth.updateUser({ phone });
    setLoading(false);
    if (sendError) {
      setError(otpErrorMessage(sendError, OTP_LENGTH, language));
      return;
    }
    setCode("");
    setSent(true);
  };

  const verify = async () => {
    setError(null);
    if (code.length !== OTP_LENGTH) {
      setError(t("me.phone.enterCode", { digits: OTP_LENGTH }));
      return;
    }
    setLoading(true);
    const supabase = getSupabase();
    const { error: verifyError } = await supabase.auth.verifyOtp({ phone, token: code, type: "phone_change" });
    if (verifyError) {
      setLoading(false);
      setError(otpErrorMessage(verifyError, OTP_LENGTH, language));
      return;
    }
    // Re-save the same number: the reply carries phone_verified and every
    // screen's cached profile picks it up. The code was good either way, so
    // a refresh that fails twice still marks the held profile Verified
    // (MESITA-6050); the next read brings the server's own row.
    let refreshed = false;
    for (let tries = 0; tries < 2 && !refreshed; tries += 1) {
      try {
        await apiUpdateConsumerProfile(supabase, { phone });
        refreshed = true;
      } catch (err) {
        console.warn("[PhoneVerify] profile refresh:", errMsg(err, "failed"));
      }
    }
    if (!refreshed) {
      const held = readCached<ConsumerProfile>(PROFILE_KEY);
      if (held && held.phone === phone) writeCached(PROFILE_KEY, { ...held, phone_verified: true });
    }
    setLoading(false);
    onVerified();
  };

  return (
    <div className="flex flex-col gap-3" data-phone-verify="">
      <p className="type-body text-muted-foreground">
        <Trans
          t={t}
          i18nKey={sent ? "me.phone.texted" : "me.phone.willText"}
          values={{ digits: OTP_LENGTH, phone }}
          components={{ phone: <span className="text-foreground font-semibold tabular-nums" /> }}
        />
      </p>
      {sent && (
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label={`${OTP_LENGTH}-digit code`}
          maxLength={OTP_LENGTH}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="123456"
          className={cn(INPUT_CLASS, "text-center text-lg tracking-[0.5em]")}
          autoFocus
        />
      )}
      {error && <p className={ERROR_BOX_CLASS}>{error}</p>}
      <button
        type="button"
        disabled={loading || (sent && code.length !== OTP_LENGTH)}
        onClick={() => void (sent ? verify() : send())}
        className={PRIMARY_BUTTON_CLASS}
      >
        {loading ? <Spinner size="sm" className="border-white/40 border-t-white" /> : sent ? "Verify" : "Text me the code"}
      </button>
      {sent && (
        <button
          type="button"
          disabled={loading}
          onClick={() => void send()}
          className="text-muted-foreground hover:text-foreground min-h-11 text-sm font-semibold transition disabled:opacity-60"
        >
          Didn&apos;t get it? Resend code
        </button>
      )}
      <button
        type="button"
        disabled={loading}
        onClick={onCancel}
        className="text-muted-foreground hover:text-foreground min-h-11 text-sm font-semibold transition disabled:opacity-60"
      >
        {cancelLabel}
      </button>
    </div>
  );
}
