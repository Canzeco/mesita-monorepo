"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { AUTH_ALT_BUTTON, AUTH_BUTTON_SIZE, AUTH_ERROR_ON_PHOTO, AUTH_PHONE_BUTTON } from "./auth-ui";
import { EmailOtpForm } from "./EmailOtpForm";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { LastUsedTag, useLastSignWay } from "./last-sign-in";
import { PhoneOtpForm } from "./PhoneOtpForm";

// THREE WAYS IN, ASKED IN ORDER (MESITA-5334, Pato 2026-11-30: "phone,
// google, email, and once you click phone, then it asks you the phone
// number not before"; /plan-design-review 2A, 3A, 5A). The first screen is
// three equal buttons: Continue with phone (green, the primary), then
// Google and Email as outlined pills. Phone or Email swaps the buttons IN
// PLACE for that form (the photo and the quote stay, the field takes focus
// so the keyboard opens), with "Other ways" to come back; Google leaves for
// Google's account chooser at once. The button this device last signed in
// with wears "Last used", so a returning guest does not open a second,
// empty account by another way.
//
// Before: the phone field and "Text me the code" sat on the first screen,
// with Google and Email as a pair under them (MESITA-5295, MESITA-5298).
// /auth/callback sends a Google sign-in that did not finish back here with
// ?error=google (MESITA-5339); the choose screen says so once.
const GOOGLE_FAILED = "Google sign-in didn't finish. Try again, or use your phone or email.";

export function SignOptions({
  redirectAfter,
  next,
  googleFailed = false,
}: {
  redirectAfter: string;
  next: string | null;
  googleFailed?: boolean;
}) {
  const [way, setWay] = useState<"choose" | "phone" | "email">("choose");
  const last = useLastSignWay();
  const phoneRef = useRef<HTMLButtonElement>(null);
  const emailRef = useRef<HTMLButtonElement>(null);
  // The way just closed, so "Other ways" hands focus back to its button.
  const returnTo = useRef<"phone" | "email" | null>(null);

  useEffect(() => {
    if (way !== "choose" || !returnTo.current) return;
    (returnTo.current === "phone" ? phoneRef : emailRef).current?.focus();
    returnTo.current = null;
  }, [way]);

  if (way !== "choose") {
    return (
      <div className="flex flex-col gap-3">
        {way === "phone" ? (
          <PhoneOtpForm redirectAfter={redirectAfter} autoFocus />
        ) : (
          <EmailOtpForm redirectAfter={redirectAfter} autoFocus />
        )}
        <button
          type="button"
          onClick={() => {
            returnTo.current = way;
            setWay("choose");
          }}
          className="inline-flex min-h-11 items-center justify-center gap-1 self-center text-sm font-semibold text-white/70 transition hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Other ways
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {googleFailed && (
        <p role="alert" className={AUTH_ERROR_ON_PHOTO}>
          {GOOGLE_FAILED}
        </p>
      )}
      <button
        ref={phoneRef}
        type="button"
        onClick={() => setWay("phone")}
        className={cn("relative", AUTH_BUTTON_SIZE, AUTH_PHONE_BUTTON)}
      >
        <Phone className="h-[18px] w-[18px]" aria-hidden />
        Continue with phone
        {last === "phone" && <LastUsedTag />}
      </button>
      <GoogleSignInButton next={next} lastUsed={last === "google"} />
      <button
        ref={emailRef}
        type="button"
        onClick={() => setWay("email")}
        className={cn("relative", AUTH_BUTTON_SIZE, AUTH_ALT_BUTTON)}
      >
        <Mail className="h-[18px] w-[18px]" aria-hidden />
        Continue with email
        {last === "email" && <LastUsedTag />}
      </button>
    </div>
  );
}
