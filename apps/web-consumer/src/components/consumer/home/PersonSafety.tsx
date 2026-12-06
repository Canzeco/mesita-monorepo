"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { cardEventOf } from "@/components/consumer/home/SocialFeed";
import { useT } from "@/i18n/useT";
import {
  apiBlockPerson,
  apiReportPerson,
  PERSON_REPORT_REASONS,
  type PersonReportReason,
} from "@/lib/api/activity";
import { useViewer } from "@/lib/identity-context";
import { goBack } from "@/lib/navigate";
import { useBrowserSupabase } from "@/lib/supabase/browser";

// BLOCK AND REPORT ON THE WEB (MESITA-5990): the phone's person screen has
// both (consumer-person-block, consumer-person-report); the web's person page
// now does too. Each opens in place under the card, never a dialog
// (CLAUDE.md › Overlays): Block asks once, Report takes a reason and a note.
// A refusal or a failed call is said under the buttons and the action stays.

/** The reasons as the phone shows them; the keys are the server's. */
const REASON_LABEL: Record<PersonReportReason, string> = {
  harassment: "Harassment",
  spam: "Spam",
  inappropriate: "Inappropriate",
  other: "Something else",
};

const BUTTON =
  "border-border text-foreground hover:bg-muted/60 focus-visible:ring-ring inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-semibold outline-none focus-visible:ring-2 disabled:opacity-50";
const DANGER =
  "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-ring inline-flex h-9 items-center rounded-full px-3.5 text-xs font-semibold outline-none focus-visible:ring-2 disabled:opacity-50";

type Open = "none" | "block" | "report" | "reported";

export function PersonSafety() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const supabase = useBrowserSupabase();
  // A signed-out visitor sees no card on the feed, so no Block or Report here
  // either: both Edge Functions require a signed-in guest.
  const signedOut = useViewer() === "anonymous";
  const event = params && !signedOut ? cardEventOf(params) : null;
  const [open, setOpen] = useState<Open>("none");
  const [reason, setReason] = useState<PersonReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  if (!event) return null;

  const show = (next: Open) => {
    setOpen(next);
    setSaid(null);
  };

  const block = () => {
    setBusy(true);
    setSaid(null);
    apiBlockPerson(supabase, event).then(
      () => goBack(router),
      () => {
        setBusy(false);
        setSaid(t("home.social.blockFailed"));
      },
    );
  };

  const report = () => {
    if (!reason) return;
    if (reason === "other" && !note.trim()) {
      setSaid(t("home.social.reportNeedNote"));
      return;
    }
    setBusy(true);
    setSaid(null);
    apiReportPerson(supabase, event, reason, note).then(
      () => {
        setBusy(false);
        setOpen("reported");
      },
      () => {
        setBusy(false);
        setSaid(t("home.social.reportFailed"));
      },
    );
  };

  return (
    <section
      className="border-border bg-card flex shrink-0 flex-col gap-3 border-t px-5 py-3"
      aria-label="Block or report"
      data-social-person-safety
    >
      {open === "none" ? (
        <div className="flex gap-2">
          <button
            type="button"
            className={BUTTON}
            onClick={() => show("block")}
          >
            Block
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={() => show("report")}
          >
            Report
          </button>
        </div>
      ) : null}
      {open === "block" ? (
        <div className="flex flex-col gap-2">
          <p className="text-foreground text-sm font-semibold">
            {t("home.social.blockTitle")}
          </p>
          <p className="text-muted-foreground text-sm">
            {t("home.social.blockLine")}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={DANGER}
              disabled={busy}
              onClick={block}
            >
              Block
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => show("none")}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {open === "report" ? (
        <div className="flex flex-col gap-2">
          <p className="text-foreground text-sm font-semibold">
            {t("home.social.reportWhy")}
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {PERSON_REPORT_REASONS.map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={reason === key}
                className={
                  reason === key
                    ? `${BUTTON} bg-foreground text-background hover:bg-foreground/90`
                    : BUTTON
                }
                onClick={() => {
                  setReason(key);
                  setSaid(null);
                }}
              >
                {REASON_LABEL[key]}
              </button>
            ))}
          </div>
          <textarea
            value={note}
            maxLength={500}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              reason === "other"
                ? t("home.social.reportNeedNote")
                : t("home.social.reportNote")
            }
            className="border-border bg-background text-foreground rounded-xl border p-3 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className={DANGER}
              disabled={busy || !reason}
              onClick={report}
            >
              Send
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => show("none")}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {open === "reported" ? (
        <p className="text-muted-foreground text-sm" role="status">
          {t("home.social.reportThanks")}
        </p>
      ) : null}
      {said ? (
        <p className="text-destructive text-sm" role="alert">
          {said}
        </p>
      ) : null}
    </section>
  );
}
