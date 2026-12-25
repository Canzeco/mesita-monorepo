import type { Language } from "@/i18n/languages";

// The card in the phone's own wallet (docs/rewards/wallet-passes.md). A plain
// module: the server reads the phone from the request, the page draws the
// button.

export type Wallet = "apple" | "google";
export const isWallet = (v: unknown): v is Wallet => v === "apple" || v === "google";

/** The wallet this phone has: Apple's on an iPhone, Google's on Android, and
 *  none on a computer. An iPad holds no passes. */
export function walletOf(userAgent: string | null): Wallet | null {
  const ua = userAgent ?? "";
  if (/iPhone|iPod/.test(ua)) return "apple";
  return /Android/.test(ua) ? "google" : null;
}

// THE BADGES. Apple and Google each let their button be shown only as their
// own artwork, unchanged, in the guest's language. The files are theirs and
// are not in this repo yet (MESITA-7734, MESITA-7735): until a wallet's badge
// is listed here, its button is not drawn. Put each file under
// public/wallet/ exactly as downloaded, and list it:
//   apple:  https://developer.apple.com/wallet/add-to-apple-wallet-guidelines/
//   google: https://developers.google.com/wallet/generic/resources/brand-guidelines
export const WALLET_BADGES: Record<Wallet, Partial<Record<Language, string>>> = {
  apple: {},
  google: {},
};

/** The badge to draw, or null: no artwork, no button. */
export const walletBadge = (wallet: Wallet, language: string): string | null =>
  WALLET_BADGES[wallet][language as Language] ?? WALLET_BADGES[wallet].en ?? null;
