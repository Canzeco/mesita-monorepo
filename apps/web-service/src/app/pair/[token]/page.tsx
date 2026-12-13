"use client";

import { use, useEffect, useState } from "react";
import { Bones } from "@/components/Bones";
import { useT } from "@/i18n/I18nProvider";
import { refusalText } from "@/i18n/words";
import { pairPhone } from "@/lib/bill-api";
import { keepPairing, phoneLabel } from "@/lib/waiter-phone";

// /pair/<token> — the owner pairs this waiter phone with the place
// (MESITA-6780). Business shows a QR of this address, good for 15 minutes,
// that pairs one phone once. The page pairs on load and keeps the place's
// key on the phone (waiter-phone.ts); from then on a guest's QR scanned on
// this phone opens their bill. Nothing else about the phone is kept.

type Read = { kind: "pairing" } | { kind: "paired"; place: string | null } | { kind: "refused"; text: string } | { kind: "failed" };

export default function PairPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const t = useT();
  const [read, setRead] = useState<Read>({ kind: "pairing" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void pairPhone(token, phoneLabel(navigator.userAgent)).then((r) => {
      if (cancelled) return;
      if (r === "failed") return setRead({ kind: "failed" });
      if ("refused" in r) return setRead({ kind: "refused", text: refusalText(r, t) });
      keepPairing({ place_id: r.place.id, place_name: r.place.name, key: r.phone_key, paired_at: new Date().toISOString() });
      setRead({ kind: "paired", place: r.place.name });
    });
    return () => {
      cancelled = true;
    };
  }, [token, nonce, t]);

  if (read.kind === "pairing") {
    return (
      <main className="proof">
        <Bones label={t("pair.pairing")} />
      </main>
    );
  }
  if (read.kind === "paired") {
    return (
      <main className="proof">
        <p className="proof-status" role="status">{t("pair.paired", { place: read.place ?? t("common.aPlace") })}</p>
        <p className="proof-line">{t("pair.pairedLine")}</p>
      </main>
    );
  }
  return (
    <main className="proof">
      <p className="proof-status warn" role="alert">{read.kind === "refused" ? read.text : t("pair.failed")}</p>
      {read.kind === "failed" ? (
        <button type="button" onClick={() => { setRead({ kind: "pairing" }); setNonce((n) => n + 1); }}>
          {t("pair.tryAgain")}
        </button>
      ) : null}
    </main>
  );
}
