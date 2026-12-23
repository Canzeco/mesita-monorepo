"use client";

import { useEffect, useState } from "react";
import { Trans } from "react-i18next";
import { useT } from "@/i18n/I18nProvider";
import { googleUrl, type Outcome } from "@/lib/api";
import { GoogleGlyph } from "./GoogleGlyph";
import { PhoneSignIn } from "./PhoneSignIn";

/** Goes to Google. `busy` ends by itself when the guest presses Back. */
export function useGoogle(placeId: string, link: boolean) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  async function go() {
    setBusy(true);
    setFailed(false);
    const url = await googleUrl(placeId, link);
    if (url) return window.location.assign(url);
    setBusy(false);
    setFailed(true);
  }
  return { busy, failed, go };
}

/** Google first, the phone second; inside another app's browser, where Google
 *  refuses, the phone alone. */
export function SignIn({ placeId, embedded, onDone }: { placeId: string; embedded: boolean; onDone: (r: Outcome) => Promise<void> }) {
  const t = useT();
  const google = useGoogle(placeId, false);
  const [phone, setPhone] = useState(false);
  return (
    <div className="actions">
      {phone ? (
        <PhoneSignIn placeId={placeId} onDone={onDone} />
      ) : (
        <>
          {!embedded && (
            <button type="button" className="go second" disabled={google.busy} onClick={() => void google.go()}>
              <GoogleGlyph />
              {t("button.google")}
            </button>
          )}
          {google.failed && <p className="error" role="alert">{t("signIn.google")}</p>}
          <button type="button" className={embedded ? "go" : "go second"} disabled={google.busy} onClick={() => setPhone(true)}>
            {t("button.phone")}
          </button>
          <p className="sub soft">{t(embedded ? "signIn.embedded" : "signIn.same")}</p>
        </>
      )}
      <p className="sub">{t("preview.sees")}</p>
      <p className="foot">
        <Trans
          t={t}
          i18nKey="signIn.legal"
          components={{
            terms: <a href="https://mesita.ai/terms" target="_blank" rel="noopener" />,
            privacy: <a href="https://mesita.ai/privacy" target="_blank" rel="noopener" />,
          }}
        />
      </p>
    </div>
  );
}
