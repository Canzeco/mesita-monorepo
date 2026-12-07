"use client";

import { useState } from "react";
import { Spinner } from "@/components/shared";
import { PhoneInputWithCountry } from "@/components/auth/PhoneInputWithCountry";
import { apiUpdateConsumerProfile, type ConsumerProfile } from "@/lib/api/profile";
import { parsePhone } from "@/lib/phone-number";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { ChevronRight } from "lucide-react";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { ME_BUTTON_CLASS } from "./settings-rows";
import { cn, errMsg } from "@/lib/utils";
import { PhonePill } from "./PhonePill";
import { useT } from "@/i18n/useT";

// THE PHONE ON ME › PROFILE (MESITA-5295, Pato 2026-11-30: "phone number
// stays in profile. its a non mandatory field"). Verified / Not verified,
// Verify (SMS code), Change (a new number is Not verified until its code) and
// Remove. Never shown to other guests.
// A ROW LIKE THE OTHERS (Pato, 2026-11-30, MESITA-5307: "keep it congruent
// … that looks like shit"): its own card under Save (it saves alone), one
// row drawn as the Details rows, "Phone | Add ›" or the number and its pill.
// A tap opens the field and real buttons in the card: one black button like
// the page's Save, quiet grey Change and Remove. Underlined links and
// "None · optional" before.
// NO SMS VERIFY HERE (Pato, 2026-12-06, MESITA-6212: "you only verify phone
// when you auth with phone"): a number typed here is saved as is; it reads
// Verified only when it is the number the guest signs in with.
const CARD = "border-border bg-card divide-border overflow-hidden rounded-2xl border divide-y";
// STACKED (Pato, 2026-12-06, MESITA-6267: "make it vertical because too
// little space when seen in mobile"): the label sits above the value, so the
// number gets the card's whole width; the chevron stays at the right.
const ROW = "flex min-h-16 w-full min-w-0 items-center gap-3 px-4 py-3 text-left";
const LABEL = "text-muted-foreground text-sm";
const MAIN_BUTTON = cn(ME_BUTTON_CLASS, "bg-foreground text-paper flex h-12 w-full items-center justify-center gap-2 rounded-full text-base disabled:opacity-60");
const QUIET_BUTTON = cn(ME_BUTTON_CLASS, "bg-muted text-foreground hover:bg-muted/70 flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-base transition disabled:opacity-60");

export function PhoneCard({ profile }: { profile: ConsumerProfile }) {
  const getSupabase = useLazyBrowserSupabase();
  const t = useT();
  const phone = profile.phone?.trim() || null;
  const verified = profile.phone_verified === true;
  const [mode, setMode] = useState<"view" | "open" | "edit">("view");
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
      setError(errMsg(err, t("me.phone.saveFailed")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveNew = async () => {
    const parsed = parsePhone(countryCode, localPhone);
    if (!parsed.ok) return setError(t(`signIn.phone.${parsed.code}`, parsed.values));
    if (await write(parsed.e164)) {
      setLocalPhone("");
      setMode("view");
    }
  };

  const close = () => {
    setMode("view");
    setError(null);
  };
  // No number: the row opens straight to the field.
  const tap = () => (mode !== "view" ? close() : setMode(phone ? "open" : "edit"));

  return (
    <section className={CARD} data-profile-phone="">
      <button type="button" onClick={tap} className={ROW} aria-expanded={mode !== "view"}>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={LABEL}>Phone</span>
          {phone ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-base font-semibold tabular-nums">{phone}</span>
              {verified ? <PhonePill verified /> : null}
            </span>
          ) : (
            <span className="text-muted-foreground text-base">Add</span>
          )}
        </span>
        <ChevronRight
          aria-hidden
          className={cn("text-muted-foreground h-4 w-4 shrink-0 transition", mode !== "view" && "rotate-90")}
        />
      </button>

      {mode === "open" && phone && (
        <div className="flex flex-col gap-3 p-4">
          <div className="flex gap-3">
            <button type="button" className={QUIET_BUTTON} onClick={() => setMode("edit")}>
              Change
            </button>
            <button
              type="button"
              className={cn(QUIET_BUTTON, "text-destructive")}
              disabled={busy}
              onClick={() => void write(null).then((ok) => ok && close())}
            >
              {busy ? <Spinner size="sm" /> : "Remove"}
            </button>
          </div>
        </div>
      )}

      {/* A form, so the keyboard's Enter / Done saves as Save does
          (MESITA-6050). */}
      {mode === "edit" && (
        <form
          className="flex flex-col gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && localPhone.trim()) void saveNew();
          }}
        >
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
          <button type="submit" disabled={busy || !localPhone.trim()} className={MAIN_BUTTON}>
            {busy ? <Spinner size="sm" className="border-white/40 border-t-white" /> : "Save"}
          </button>
          <button type="button" disabled={busy} onClick={close} className={QUIET_BUTTON}>
            Cancel
          </button>
        </form>
      )}

      {error && (
        <div className="p-4">
          <p className={ERROR_BOX_CLASS}>{error}</p>
        </div>
      )}
    </section>
  );
}
