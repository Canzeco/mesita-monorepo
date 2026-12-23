"use client";

import { type AuthRefusal, otpLine, parsePhone } from "@mesita/place-profile/lib/phone-sign-in";
import { type FormEvent, useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { type Outcome, sendSession } from "@/lib/api";
import { COUNTRIES } from "@/lib/phone-countries";
import { codeClient } from "@/lib/supabase/code-client";

const DIGITS = 6;
const RESEND_S = 60;

/** The phone code: sent and checked from this browser, then the session is
 *  handed to the server and forgotten here. */
export function PhoneSignIn({ placeId, onDone }: { placeId: string; onDone: (r: Outcome) => Promise<void> }) {
  const t = useT();
  const [country, setCountry] = useState("MX");
  const [typed, setTyped] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const say = (e: AuthRefusal | null) => {
    const line = otpLine(e, DIGITS);
    setError(t(line.key, { ...line.values, defaultValue: line.fallback }));
  };

  async function send(to: string) {
    setBusy(true);
    setError(null);
    try {
      const { error: refused } = await codeClient().auth.signInWithOtp({ phone: to });
      if (refused) return say(refused);
      setSentTo(to);
      setCode("");
      setWait(RESEND_S);
    } finally {
      setBusy(false);
    }
  }

  function onNumber(e: FormEvent) {
    e.preventDefault();
    const at = COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[0];
    const p = parsePhone(at, typed);
    if (!p.ok) return setError(t(`signIn.phone.${p.code}`, p.values));
    void send(p.e164);
  }

  async function onCode(e: FormEvent) {
    e.preventDefault();
    if (!sentTo || busy) return;
    if (code.length !== DIGITS) return say({ code: "otp_expired" });
    setBusy(true);
    setError(null);
    const { data, error: refused } = await codeClient().auth.verifyOtp({ phone: sentTo, token: code, type: "sms" });
    if (refused || !data.session) {
      setBusy(false);
      return say(refused);
    }
    // The code is spent: from here the page goes on from what the server says.
    await onDone(await sendSession(placeId, { access_token: data.session.access_token, refresh_token: data.session.refresh_token }));
  }

  if (!sentTo) {
    return (
      <form className="actions" onSubmit={onNumber} noValidate>
        <label className="field">
          {t("signIn.country")}
          <select value={country} onChange={(e) => setCountry(e.target.value)} autoComplete="tel-country-code">
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{`${c.flag} ${c.name} +${c.dial}`}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("signIn.phoneLabel")}
          <input autoFocus type="tel" inputMode="tel" autoComplete="tel-national" value={typed} onChange={(e) => setTyped(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "phone-error" : undefined} />
        </label>
        {error && <p id="phone-error" className="error" role="alert">{error}</p>}
        <button type="submit" className="go" disabled={busy}>
          {t("button.text")}
        </button>
        <p className="foot">{t("signIn.sms")}</p>
      </form>
    );
  }
  return (
    <form className="actions" onSubmit={onCode} noValidate>
      <p role="status">{t("signIn.sent", { digits: DIGITS, phone: sentTo })}</p>
      <label className="field">
        {t("signIn.codeLabel", { digits: DIGITS })}
        <input
          autoFocus
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, DIGITS))}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "phone-error" : undefined}
        />
      </label>
      {error && <p id="phone-error" className="error" role="alert">{error}</p>}
      <button type="submit" className="go" disabled={busy}>
        {t("button.verify")}
      </button>
      <div className="row">
        <button type="button" className="text" disabled={busy || wait > 0} onClick={() => void send(sentTo)}>
          {wait > 0 ? t("signIn.resendIn", { seconds: wait }) : t("button.resend")}
        </button>
        <button type="button" className="text" disabled={busy} onClick={() => { setSentTo(null); setError(null); }}>
          {t("button.change")}
        </button>
      </div>
    </form>
  );
}
