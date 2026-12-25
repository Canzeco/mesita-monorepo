"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Wallet, walletBadge } from "@/lib/wallet";

// "Add to Apple Wallet" on an iPhone, "Add to Google Wallet" on Android, and
// nothing anywhere else. Drawn only as the wallet's own badge, and only when
// the card's read says that wallet is set up. A link, not a script: the phone
// opens the pass, or Google's page, from where it went. What failed comes
// back as the page's one sentence (?note=wallet).
export function WalletButton({ placeId, wallet }: { placeId: string; wallet: Wallet }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  // Wallet's sheet opens over the page, which stays: the button comes back.
  useEffect(() => {
    if (!busy) return;
    const id = window.setTimeout(() => setBusy(false), 8_000);
    return () => window.clearTimeout(id);
  }, [busy]);
  const badge = walletBadge(wallet, i18n.language);
  if (!badge) return null;
  return (
    <a
      className="wallet"
      href={`/api/wallet/${wallet}?place=${placeId}`}
      aria-busy={busy}
      aria-disabled={busy}
      onClick={(e) => {
        if (busy) e.preventDefault();
        else setBusy(true);
      }}
    >
      {/* The wallet's own artwork, unchanged. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={badge} alt={t(`wallet.${wallet}`)} height={48} />
      {busy && <span className="sub" role="status">{t("wallet.making")}</span>}
    </a>
  );
}
