"use client";

import { useState } from "react";
import { EmailOtpForm } from "./EmailOtpForm";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { PhoneOtpForm } from "./PhoneOtpForm";

// THREE WAYS IN (MESITA-5295, Pato 2026-11-30): phone, Google, email. The
// phone form leads (a phone sign-in is a Verified phone from the start);
// Google sits under it; email swaps in for the phone form on a tap.
export function SignOptions({ redirectAfter, next }: { redirectAfter: string; next: string | null }) {
  const [way, setWay] = useState<"phone" | "email">("phone");
  return (
    <div className="flex flex-col gap-3">
      {way === "phone" ? <PhoneOtpForm redirectAfter={redirectAfter} /> : <EmailOtpForm redirectAfter={redirectAfter} />}
      <div className="flex items-center gap-3 text-xs font-semibold text-white/60" aria-hidden>
        <span className="h-px flex-1 bg-white/25" />
        or
        <span className="h-px flex-1 bg-white/25" />
      </div>
      <GoogleSignInButton next={next} />
      <button
        type="button"
        onClick={() => setWay(way === "phone" ? "email" : "phone")}
        className="min-h-11 text-center text-sm font-semibold text-white/85 transition hover:text-white"
      >
        {way === "phone" ? "Continue with email" : "Continue with phone"}
      </button>
    </div>
  );
}
