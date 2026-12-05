"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, CircleCheck } from "lucide-react";
import { EmptyState, Skeleton } from "@/components/shared";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { useT } from "@/i18n/useT";
import { signHref } from "@/lib/anonymous";
import { useViewer } from "@/lib/identity-context";
import { href } from "@/lib/routes/href";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { cn } from "@/lib/utils";
import { welcomeItems, type WelcomeItem } from "@/lib/welcome-list";

// ME › WELCOME (Pato, 2026-12-04, Genesis C2, MESITA-5748: "Tapping it opens
// a three-item to-do list: phone verified, Instagram added, profile photo
// added. Each item links to the place where the guest completes it"). Three
// rows, each done or to do, read from the kept profile row, so a row turns
// done the moment its page saves. Facts only: whether a Welcome can be
// bought is the server's answer.

/** "Welcome" stays English in every language (the spec's glossary). */
const TITLE = "Welcome";

const ROW = "flex min-h-14 w-full items-center gap-3 px-4 py-3";
const LIST = "border-border bg-card divide-border/60 flex flex-col divide-y overflow-hidden rounded-2xl border";

/** /me/welcome: signed out goes to the sign-in and back here. */
export function WelcomePage() {
  const router = useRouter();
  const viewer = useViewer();
  const t = useT();
  const here = href("meWelcome");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const { data: profile, error, reload } = useConsumerProfile();
  return (
    <MeScreen title={TITLE}>
      {profile ? (
        <div className="flex flex-col gap-3">
          <p className="text-muted-foreground px-1 text-sm">{t("welcome.unlocks")}</p>
          <ul role="list" aria-label={TITLE} className={LIST}>
            {welcomeItems(profile).map((item) => (
              <li key={item.id}>
                <WelcomeRow item={item} />
              </li>
            ))}
          </ul>
        </div>
      ) : error ? (
        <EmptyState
          icon={CircleCheck}
          title={t("welcome.errorTitle")}
          description={t("welcome.errorLine")}
          action={{ label: t("welcome.retry"), onClick: reload }}
        />
      ) : (
        <WelcomeListSkeleton />
      )}
    </MeScreen>
  );
}

/** One item: its mark, what to do, and Done or the way in. Done rows stay
 *  doors: the guest can change the phone, the handle or the photo there. */
function WelcomeRow({ item }: { item: WelcomeItem }) {
  const t = useT();
  return (
    <PushLink
      href={href(item.route)}
      className={cn(ROW, "hover:bg-muted text-left transition")}
      data-welcome-item={item.id}
      data-done={item.done}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
          item.done ? "bg-foreground text-paper border-foreground" : "border-border",
        )}
      >
        {item.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 flex-1 text-sm font-semibold">{t(`welcome.${item.id}`)}</span>
      <span className="text-muted-foreground type-label shrink-0">
        {item.done ? t("welcome.done") : t("welcome.todo")}
      </span>
      <ChevronRight className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden />
    </PushLink>
  );
}

/** The list while the profile loads: the real frame, three grey rows. */
function WelcomeListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <Skeleton className="mx-1 h-4 w-64 max-w-full rounded" />
      <div className={LIST}>
        {[0, 1, 2].map((i) => (
          <div key={i} className={ROW}>
            <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-36 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** /me/welcome's route fallback. */
export function WelcomeSkeleton() {
  return (
    <MeScreen title={TITLE}>
      <WelcomeListSkeleton />
      <p role="status" className="sr-only">
        Loading Welcome
      </p>
    </MeScreen>
  );
}
