import { HandCoinsIcon } from "@phosphor-icons/react/dist/ssr";

// Manage › Credit lines (MESITA-5409): approve, reject or end the credit
// lines places sign, and grant one by hand. Replaces Offers › Credits Limit.
export const CREDIT_LINES_PARENT = { href: "/credit-lines", label: "Credit Lines", Icon: HandCoinsIcon } as const;

/** "3 · oldest 2d", capped at 9+; null when nothing waits. */
export function creditLinesBadge(count: number, oldestSignedAt: string | null, now = Date.now()): string | null {
  if (count <= 0) return null;
  const n = count > 9 ? "9+" : String(count);
  if (!oldestSignedAt) return n;
  const mins = Math.max(0, Math.floor((now - Date.parse(oldestSignedAt)) / 60_000));
  const age = mins < 60 ? `${mins}m` : mins < 1440 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`;
  return `${n} · oldest ${age}`;
}
