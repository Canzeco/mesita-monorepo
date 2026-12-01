"use client";

import { useState } from "react";
import { Spinner } from "@/components/shared";
import { PhoneInputWithCountry } from "@/components/auth/PhoneInputWithCountry";
import { apiUpdateConsumerProfile, type ConsumerProfile } from "@/lib/api/profile";
import { parsePhone } from "@/lib/phone-otp";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { ERROR_BOX_CLASS, PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import { PhonePill, PhoneVerify } from "./PhoneVerify";

// THE PHONE ON ME › PROFILE (MESITA-5295, Pato 2026-11-30: "phone number
// stays in profile. its a non mandatory field"). One card: the number and
// Verified / Not verified, then Verify (SMS code), Change (a new number is
// Not verified until its code) and Remove. Never shown to other guests.
const LINK = "text-foreground min-h-11 px-1 text-sm font-semibold underline underline-offset-2 disabled:opacity-50";

export function PhoneCard({ profile }: { profile: ConsumerProfile }) {
  const getSupabase = useLazyBrowserSupabase();
  const phone = profile.phone?.trim() || null;
  const verified = profile.phone_verified === true;
  const [mode, setMode] = useState<"view" | "edit" | "verify">("view");
  const [countryCode, setCountryCode] = useState("MX");
  const [localPhone, setLocalPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const write = async (next: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await apiUpdateConsumerProfile(getSupabase(), { phone: next });
      return true;
    } catch (err) {
      setError(errMsg(err, "Couldn't save your phone."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveNew = async () => {
    const parsed = parsePhone(countryCode, localPhone);
    if (!parsed.ok) return setError(parsed.error);
    if (await write(parsed.e164)) {
      setLocalPhone("");
      setMode(parsed.e164 === phone && verified ? "view" : "verify");
    }
  };

  return (
    <section className="border-border bg-card rounded-2xl border p-4" data-profile-phone="">
      <div className="flex min-h-8 items-center gap-3">
        <span className="text-muted-foreground w-28 shrink-0 text-sm">Phone</span>
        {phone ? (
          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
            <span className="truncate text-base font-semibold tabular-nums">{phone}</span>
            <PhonePill verified={verified} />
          </span>
        ) : (
          <span className="text-muted-foreground flex-1 text-base">None · optional</span>
        )}
      </div>

      {mode === "view" && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4">
          {phone && !verified && (
            <button type="button" className={LINK} onClick={() => setMode("verify")}>
              Verify
            </button>
          )}
          <button type="button" className={LINK} onClick={() => setMode("edit")}>
            {phone ? "Change" : "Add a phone"}
          </button>
          {phone && (
            <button type="button" className={LINK} disabled={busy} onClick={() => void write(null)}>
              {busy ? <Spinner size="sm" /> : "Remove"}
            </button>
          )}
        </div>
      )}

      {mode === "edit" && (
        <div className="mt-3 flex flex-col gap-3">
          <PhoneInputWithCountry
            tone="page"
            value={localPhone}
            onChange={(v) => {
              setLocalPhone(v);
              setError(null);
            }}
            countryCode={countryCode}
            onCountryChange={setCountryCode}
          />
          <button type="button" disabled={busy || !localPhone.trim()} onClick={() => void saveNew()} className={PRIMARY_BUTTON_CLASS}>
            {busy ? <Spinner size="sm" className="border-white/40 border-t-white" /> : "Save"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode("view");
              setError(null);
            }}
            className="text-muted-foreground min-h-11 text-sm font-semibold"
          >
            Cancel
          </button>
        </div>
      )}

      {mode === "verify" && phone && (
        <div className="mt-3">
          <PhoneVerify phone={phone} onVerified={() => setMode("view")} onCancel={() => setMode("view")} />
        </div>
      )}

      {error && <p className={cn(ERROR_BOX_CLASS, "mt-3")}>{error}</p>}
    </section>
  );
}
