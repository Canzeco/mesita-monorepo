"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/shared";
import { forgetTrail } from "@/lib/navigate";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { PhoneInputWithCountry } from "./PhoneInputWithCountry";
import {
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  otpErrorMessage,
} from "@/lib/phone-otp";
import { parsePhone } from "@/lib/phone-number";
import { INPUT_CLASS, PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { AUTH_BUTTON_SIZE, AUTH_ERROR_ON_PHOTO } from "./auth-ui";
import { rememberSignWay } from "./last-sign-in";
import { useSignInLanguage } from "@/i18n/GuestLanguageProvider";
import { useT } from "@/i18n/useT";

// GREEN FOR THE PHONE (Pato, 2026-11-17, MESITA-4286: "use a more standard
// login button. and since its phone registration maybe a green box
// instead"): the send and verify buttons are the phone's green with white
// words, the way a phone sign-in reads; every other primary stays ink.
const PHONE_GREEN = "bg-green-600 text-white hover:bg-green-700";

// ON THE PHOTO (MESITA-4309): the form sits on the sign-in photo's dark
// foot, so its words are white, an error is a white box with red words,
// and a note is a frosted one. The fields stay white with ink type.
const INFO_ON_PHOTO = "rounded-lg bg-white/15 px-3 py-2 text-sm text-white";
const LINK_ON_PHOTO =
  "text-white/70 hover:text-white transition disabled:opacity-50";

// Two-step phone OTP. Phone is the identity — there's no "create account"
// vs "sign in" anymore; first verify on a number creates the auth.user,
// subsequent verifies sign that user in. Single flow for both consumer and
// business surfaces — the parent passes the post-verify redirect.
//
// The number is normalized + length-checked before it leaves the browser
// (see lib/phone-otp.ts): every send is a real SMS we pay Twilio for, and
// a malformed one comes back as an unreadable provider string.
//
// TEXT ONLY (Pato, 2026-11-18, MESITA-4317: "remove call verification.
// Just phone verification"): the code comes by text message, one way; the
// "Call me instead" link and its resend (MESITA-3470) are gone.

type Step = "phone" | "code";

export function PhoneOtpForm({ redirectAfter, autoFocus = false }: { redirectAfter: string; autoFocus?: boolean }) {
  const router = useRouter();
  const supabase = useBrowserSupabase();
  // MESITA-5758 / MESITA-5899: the per-number refusal ("too many codes")
  // reads in the guest's language inside the shell, else the browser's.
  const language = useSignInLanguage();
  // Every sentence below in that language (MESITA-5819); buttons stay English.
  const t = useT();
  const say = (key: string, values: Record<string, unknown> = {}) =>
    t(key, { lng: language, ...values });

  // The visible "Phone number" label names the number field, not the
  // country picker that sits first inside the pill (MESITA-6048).
  const phoneId = useId();
  const [step, setStep] = useState<Step>("phone");
  const [countryCode, setCountryCode] = useState("MX");
  const [localPhone, setLocalPhone] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // Seconds left on Supabase's per-number send window. Ticked by the effect
  // below so "Resend" states the wait instead of failing into a raw
  // "you can only request this after 60 seconds" from the API.
  const [cooldown, setCooldown] = useState(0);
  // The number the cooldown belongs to: another number sends at once.
  const [cooldownPhone, setCooldownPhone] = useState("");

  const parsed = useMemo(
    () => parsePhone(countryCode, localPhone),
    [countryCode, localPhone],
  );
  const e164 = parsed.ok ? parsed.e164 : "";

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const sendCode = async () => {
    setError(null);
    setInfo(null);
    if (!parsed.ok) {
      setError(say(`signIn.phone.${parsed.code}`, parsed.values));
      return false;
    }
    if (cooldown > 0 && cooldownPhone === parsed.e164) {
      setError(say("signIn.otp.holdOnSeconds", { seconds: cooldown }));
      return false;
    }
    setLoading(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      phone: parsed.e164,
    });
    setLoading(false);
    if (sendError) {
      setError(otpErrorMessage(sendError, OTP_LENGTH, language));
      return false;
    }
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setCooldownPhone(parsed.e164);
    return true;
  };

  const sentMessage = say("signIn.sent", { digits: OTP_LENGTH });

  const startVerification = async () => {
    // Back to the same number inside its cooldown: the code sent still works.
    if (cooldown > 0 && cooldownPhone === e164) {
      setError(null);
      setStep("code");
      setInfo(sentMessage);
      return;
    }
    if (await sendCode()) {
      setStep("code");
      setInfo(sentMessage);
    }
  };

  // Resend stays on the code step, so the user never loses the number.
  const resendCode = async () => {
    if (await sendCode()) {
      setCode("");
      setInfo(sentMessage);
    }
  };

  const verifyCode = async () => {
    setError(null);
    setInfo(null);
    const token = code.replace(/\D/g, "");
    if (token.length !== OTP_LENGTH) {
      setError(say("signIn.enterCode", { digits: OTP_LENGTH }));
      return;
    }
    setLoading(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      phone: e164,
      token,
      type: "sms",
    });
    if (verifyError) {
      setLoading(false);
      setError(otpErrorMessage(verifyError, OTP_LENGTH, language));
      return;
    }
    rememberSignWay("phone");
    // A sign-in starts a new Back trail: the screens under this one were the
    // previous guest's (MESITA-4622).
    forgetTrail();
    // Force a server-side re-render so SSR pages see the new cookie.
    router.push(redirectAfter);
    router.refresh();
  };

  if (step === "phone") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void startVerification();
        }}
        className="flex flex-col gap-3"
      >
        <div>
          {/* A visible label (MESITA-5298): the placeholder alone was the
              only name the field had. A tap on it focuses the number. */}
          <label htmlFor={phoneId} className="mb-1.5 block text-sm font-semibold text-white/70">
            {say("signIn.phoneLabel")}
          </label>
          <PhoneInputWithCountry
            id={phoneId}
            value={localPhone}
            onChange={setLocalPhone}
            countryCode={countryCode}
            onCountryChange={setCountryCode}
            placeholder="55 1234 5678"
            required
            autoFocus={autoFocus}
          />
        </div>

        {error && (
          <p role="alert" className={AUTH_ERROR_ON_PHOTO}>
            {error}
          </p>
        )}

        {/* The one button (MESITA-4317). Never greyed out while typing: a
            short number answers on tap. */}
        <button
          type="submit"
          disabled={loading}
          className={cn(
            PRIMARY_BUTTON_CLASS,
            AUTH_BUTTON_SIZE,
            PHONE_GREEN,
            "mt-1",
          )}
        >
          {loading ? (
            <Spinner size="sm" className="border-white/40 border-t-white" />
          ) : (
            "Text me the code"
          )}
        </button>

      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verifyCode();
      }}
      className="flex flex-col gap-3"
    >
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setStep("phone");
            setCode("");
            setError(null);
            setInfo(null);
          }}
          className={cn(
            LINK_ON_PHOTO,
            "inline-flex min-h-11 items-center gap-1 text-sm font-semibold",
          )}
        >
          <ArrowLeft className="h-3 w-3" />
          Change number
        </button>
        <span className="text-sm text-white/70 tabular-nums">{e164}</span>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-white/70">
          {say("signIn.codeLabel", { digits: OTP_LENGTH })}
        </span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={OTP_LENGTH}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="123456"
          data-field-size="lg"
          className={cn(
            INPUT_CLASS,
            "text-foreground h-14 rounded-full border-transparent text-center text-lg tracking-[0.5em] focus:border-white",
          )}
          autoFocus
          required
        />
      </label>

      {/* Announced as they appear (MESITA-6048): the note politely, an
          error at once. */}
      {info && (
        <p role="status" className={INFO_ON_PHOTO}>
          {info}
        </p>
      )}
      {error && (
        <p role="alert" className={AUTH_ERROR_ON_PHOTO}>
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading || code.length !== OTP_LENGTH}
        className={cn(
          PRIMARY_BUTTON_CLASS,
          AUTH_BUTTON_SIZE,
          PHONE_GREEN,
          "mt-2",
        )}
      >
        {loading ? (
          <Spinner size="sm" className="border-white/40 border-t-white" />
        ) : (
          "Verify"
        )}
      </button>

      <button
        type="button"
        onClick={() => void resendCode()}
        disabled={loading || cooldown > 0}
        className={cn(
          LINK_ON_PHOTO,
          "min-h-11 text-center text-sm font-semibold",
        )}
      >
        {cooldown > 0
          ? `Resend code in ${cooldown}s`
          : "Didn't get it? Resend code"}
      </button>
    </form>
  );
}
