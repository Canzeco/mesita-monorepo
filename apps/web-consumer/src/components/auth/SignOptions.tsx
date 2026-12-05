"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { AUTH_BUTTON_SIZE, AUTH_ERROR_ON_PHOTO, AUTH_PHONE_BUTTON } from "./auth-ui";
import { LastUsedTag, useLastSignWay } from "./last-sign-in";
import { OAuthSignInButton } from "./OAuthSignInButton";
import { PhoneOtpForm } from "./PhoneOtpForm";
import { SignWords } from "./SignWords";

// APPLE · GOOGLE · PHONE (MESITA-5404, Pato 2026-12-01: "disable email
// login for the moment. just use google or phone", then "also enable apple
// login btw — apple, google, phone"). The first screen is the ways in,
// stacked in that order: Apple and Google as outlined pills, phone in green.
// Apple shows only while Supabase's Apple provider is on (`appleOn`, read
// by the page), so the button never leads to a provider error.
//
// Phone swaps the buttons IN PLACE for its form (the photo and the quote
// stay, the field takes focus so the keyboard opens), with "Other ways" to
// come back; Apple and Google leave for the provider at once. The button
// this device last signed in with wears "Last used", so a returning guest
// does not open a second, empty account by another way.
//
// Before: phone, Google, email (MESITA-5334); email sign-in is gone until
// it has a real sender (MESITA-5339). /auth/callback sends a provider
// sign-in that did not finish back here with ?error=oauth; the choose
// screen says so once (signIn.oauthFailed).

export function SignOptions({
  redirectAfter,
  next,
  oauthFailed = false,
  appleOn = false,
}: {
  redirectAfter: string;
  next: string | null;
  oauthFailed?: boolean;
  appleOn?: boolean;
}) {
  const [way, setWay] = useState<"choose" | "phone">("choose");
  const last = useLastSignWay();
  const phoneRef = useRef<HTMLButtonElement>(null);
  // Set when the phone form closes, so "Other ways" hands focus back.
  const returnTo = useRef(false);

  useEffect(() => {
    if (way !== "choose" || !returnTo.current) return;
    phoneRef.current?.focus();
    returnTo.current = false;
  }, [way]);

  if (way === "phone") {
    return (
      <div className="flex flex-col gap-3">
        <PhoneOtpForm redirectAfter={redirectAfter} autoFocus />
        <button
          type="button"
          onClick={() => {
            returnTo.current = true;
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
      {oauthFailed && (
        <p role="alert" className={AUTH_ERROR_ON_PHOTO}>
          {/* In the sign-in language (MESITA-5819). */}
          <SignWords k="signIn.oauthFailed" />
        </p>
      )}
      {appleOn && <OAuthSignInButton provider="apple" next={next} lastUsed={last === "apple"} />}
      <OAuthSignInButton provider="google" next={next} lastUsed={last === "google"} />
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
    </div>
  );
}
