"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/shared";
import { forgetTrail } from "@/lib/navigate";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { EMAIL_OTP_LENGTH, otpErrorMessage } from "@/lib/phone-otp";
import { INPUT_CLASS, PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { AUTH_BUTTON_SIZE } from "./auth-ui";
import { rememberSignWay } from "./last-sign-in";

// Continue with email (MESITA-5295): the phone form's twin. An email, then
// the code Auth mails (EMAIL_OTP_LENGTH digits, the cloud's
// mailer_otp_length), then post-signin. First code on an address makes the
// account. Ink button: green is the phone's.
const ERROR_ON_PHOTO = "rounded-lg bg-white px-3 py-2 text-sm text-destructive";
const INFO_ON_PHOTO = "rounded-lg bg-white/15 px-3 py-2 text-sm text-white";
const LINK_ON_PHOTO = "text-white/70 hover:text-white transition disabled:opacity-50";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailOtpForm({ redirectAfter, autoFocus = false }: { redirectAfter: string; autoFocus?: boolean }) {
  const router = useRouter();
  const supabase = useBrowserSupabase();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const address = email.trim().toLowerCase();

  const sendCode = async () => {
    setError(null);
    setInfo(null);
    if (!EMAIL_RE.test(address)) {
      setError("Enter your email address.");
      return;
    }
    setLoading(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true },
    });
    setLoading(false);
    if (sendError) {
      setError(otpErrorMessage(sendError, EMAIL_OTP_LENGTH));
      return;
    }
    setCode("");
    setStep("code");
    setInfo(`We just emailed you a ${EMAIL_OTP_LENGTH}-digit code.`);
  };

  const verifyCode = async () => {
    setError(null);
    setInfo(null);
    const token = code.replace(/\D/g, "");
    if (token.length !== EMAIL_OTP_LENGTH) {
      setError(`Enter the ${EMAIL_OTP_LENGTH}-digit code we emailed you.`);
      return;
    }
    setLoading(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: address, token, type: "email" });
    if (verifyError) {
      setLoading(false);
      setError(otpErrorMessage(verifyError, EMAIL_OTP_LENGTH));
      return;
    }
    rememberSignWay("email");
    forgetTrail();
    router.push(redirectAfter);
    router.refresh();
  };

  if (step === "email") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendCode();
        }}
        className="flex flex-col gap-3"
      >
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-white/70">Email</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            autoFocus={autoFocus}
            className={cn(INPUT_CLASS, "text-foreground h-14 rounded-full border-transparent px-5 text-base focus:border-white")}
            required
          />
        </label>
        {error && <p className={ERROR_ON_PHOTO}>{error}</p>}
        <button type="submit" disabled={loading} className={cn(PRIMARY_BUTTON_CLASS, AUTH_BUTTON_SIZE, "mt-1 bg-green-600 text-white hover:bg-green-700")}>
          {loading ? <Spinner size="sm" className="border-white/40 border-t-white" /> : "Email me the code"}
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
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setCode("");
            setError(null);
            setInfo(null);
          }}
          className={cn(LINK_ON_PHOTO, "inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold")}
        >
          <ArrowLeft className="h-3 w-3" />
          Change email
        </button>
        <span className="truncate text-sm text-white/70">{address}</span>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-white/70">{EMAIL_OTP_LENGTH}-digit code</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={EMAIL_OTP_LENGTH}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          data-field-size="lg"
          className={cn(
            INPUT_CLASS,
            "text-foreground h-14 rounded-full border-transparent text-center text-lg tracking-[0.35em] focus:border-white",
          )}
          autoFocus
          required
        />
      </label>
      {info && <p className={INFO_ON_PHOTO}>{info}</p>}
      {error && <p className={ERROR_ON_PHOTO}>{error}</p>}
      <button
        type="submit"
        disabled={loading || code.length !== EMAIL_OTP_LENGTH}
        className={cn(PRIMARY_BUTTON_CLASS, AUTH_BUTTON_SIZE, "mt-2 bg-green-600 text-white hover:bg-green-700")}
      >
        {loading ? <Spinner size="sm" className="border-white/40 border-t-white" /> : "Verify"}
      </button>
      <button
        type="button"
        onClick={() => void sendCode()}
        disabled={loading}
        className={cn(LINK_ON_PHOTO, "min-h-11 text-center text-sm font-semibold")}
      >
        Didn&apos;t get it? Resend code
      </button>
    </form>
  );
}
