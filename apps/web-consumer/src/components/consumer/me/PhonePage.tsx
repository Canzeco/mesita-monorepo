"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { EmptyState, Skeleton } from "@/components/shared";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { PhoneCard } from "@/components/consumer/me/PhoneCard";
import { href } from "@/lib/routes/href";
import { signHref } from "@/lib/anonymous";
import { useViewer } from "@/lib/identity-context";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { useT } from "@/i18n/useT";

// ME › PHONE, ITS OWN PAGE (Pato, 2026-11-30, MESITA-5346: "phone must be a
// modal on its own"), a cell beside Instagram on the Me grid. The card is
// PhoneCard (MESITA-5295/5307): add, Verify by SMS, Change, Remove. It sat
// under Profile's Save before. Optional, and never shown to other guests.

/** The line under the card, in the guest's language (MESITA-5819). */
function PhoneLine() {
  const t = useT();
  return <p className="text-muted-foreground type-label px-1">{t("me.phone.line")}</p>;
}

/** /me/phone: signed out goes to the sign-in and back here. */
export function PhonePage() {
  const router = useRouter();
  const viewer = useViewer();
  const here = href("mePhone");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const t = useT();
  const { data: profile, error, reload } = useConsumerProfile();
  return (
    <MeScreen title="Phone">
      {/* A failed read is the centred empty state with Try again, never a
          skeleton that waits forever (MESITA-6050). */}
      {!profile && error ? (
        <EmptyState
          icon={Phone}
          title={t("me.routeError.title")}
          description={t("me.checkConnection")}
          action={{ label: "Try again", onClick: reload }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {profile ? <PhoneCard profile={profile} /> : <PhoneCardSkeleton />}
          <PhoneLine />
        </div>
      )}
    </MeScreen>
  );
}

/** PhoneCard's one row while the profile loads: the real frame, data grey. */
export function PhoneCardSkeleton() {
  return (
    <div className="border-border bg-card flex min-h-16 flex-col justify-center gap-1 rounded-2xl border px-4 py-3" aria-hidden>
      <span className="text-muted-foreground text-sm">Phone</span>
      <Skeleton className="h-4 w-32 rounded" />
    </div>
  );
}

/** /me/phone's route fallback. */
export function PhoneSkeleton() {
  return (
    <MeScreen title="Phone">
      <div className="flex flex-col gap-3">
        <PhoneCardSkeleton />
        <PhoneLine />
      </div>
      <p role="status" className="sr-only">
        Loading phone
      </p>
    </MeScreen>
  );
}
