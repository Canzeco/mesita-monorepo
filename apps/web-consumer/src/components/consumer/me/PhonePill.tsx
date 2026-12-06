import { cn } from "@/lib/utils";

/** Verified beside the number the guest signs in with. A phone is verified
 *  only by signing in with it (Pato, 2026-12-06, MESITA-6212); the SMS
 *  verify screen on Me and in onboarding is gone. */
export function PhonePill({ verified }: { verified: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold",
        verified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900",
      )}
      data-phone-verified={verified ? "yes" : "no"}
    >
      {verified ? "Verified" : "Not verified"}
    </span>
  );
}
