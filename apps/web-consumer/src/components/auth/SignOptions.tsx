"use client";

import { useState } from "react";
import { Mail, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { AUTH_ALT_BUTTON, AUTH_BUTTON_SIZE } from "./auth-ui";
import { EmailOtpForm } from "./EmailOtpForm";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { PhoneOtpForm } from "./PhoneOtpForm";

// THREE WAYS IN (MESITA-5295, Pato 2026-11-30): phone, Google, email. The
// phone form leads (a phone sign-in is a Verified phone from the start).
// THE OTHER TWO SIDE BY SIDE (MESITA-5298, Pato: "make this design better …
// don't complicate"): Google and Email are two equal outlined pills under
// the green button; tapping Email swaps the form and the pill reads Phone.
// An "or" rule, a white Google button and an email text link before.
export function SignOptions({ redirectAfter, next }: { redirectAfter: string; next: string | null }) {
  const [way, setWay] = useState<"phone" | "email">("phone");
  const Other = way === "phone" ? Mail : Phone;
  return (
    <div className="flex flex-col gap-3">
      {way === "phone" ? <PhoneOtpForm redirectAfter={redirectAfter} /> : <EmailOtpForm redirectAfter={redirectAfter} />}
      <div className="grid grid-cols-2 gap-3">
        <GoogleSignInButton next={next} />
        <button
          type="button"
          onClick={() => setWay(way === "phone" ? "email" : "phone")}
          className={cn(AUTH_BUTTON_SIZE, AUTH_ALT_BUTTON)}
        >
          <Other className="h-[18px] w-[18px]" aria-hidden />
          {way === "phone" ? "Email" : "Phone"}
        </button>
      </div>
    </div>
  );
}
