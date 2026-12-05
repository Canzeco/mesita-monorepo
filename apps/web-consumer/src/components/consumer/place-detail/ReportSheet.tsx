"use client";

import { Fragment, useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  RowDivider,
  SettingsGroup,
} from "@/components/consumer/me/settings-rows";
import { PlaceSubpage } from "@/components/consumer/place-detail/PlaceSubpage";
import { EFError } from "@/lib/api/_invoke";
import {
  apiReportPlace,
  NOTE_REQUIRED,
  PLACE_REPORT_NOTE_MAX,
  PLACE_REPORT_REASONS,
  type PlaceReportReason,
} from "@/lib/api/reports";
import { isMesitaPlaceId } from "@/lib/api/activity";
import type { PlaceDetail } from "@/lib/place-detail";
import { href } from "@/lib/routes/href";
import { goBack } from "@/lib/navigate";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import { PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// REPORT, A PAGE AT /place/<id>/report (MESITA-4111). It was a sheet opened
// from the three dots (Pato, MESITA-2684: "three dots is a button to
// report"), Instagram's way: why, one reason, then Send. It is the guest's
// feedback channel (MESITA-3024): once a reason is picked a note box asks the
// right question for it ("Which link?" for a wrong link), and Something else
// needs words. Send stores it (consumer-place-report); every send is its
// own row and lands on admin's Activity › Feedback. A refused send (4xx) says
// why here and keeps the page open with the choice intact; network, session
// and server failures are said once, by the app's error notifier
// (MESITA-3021).
// decision: an in-app report that is stored, not a mailto to support (a mail
// app leaves the screen and nothing reaches the catalog).

export function PlaceReportPage({ place }: { place: PlaceDetail }) {
  const t = useT();
  const router = useRouter();
  const back = useCallback(
    () => goBack(router, href("place", { id: place.id })),
    [router, place.id],
  );
  return (
    <PlaceSubpage title="Report" placeName={place.name} placeId={place.id}>
      {isMesitaPlaceId(place.id) ? (
        <ReportForm place={place} onDone={back} />
      ) : (
        <p className="text-muted-foreground px-4 py-6 text-center text-sm">
          {t("place.report.nothing")}
        </p>
      )}
    </PlaceSubpage>
  );
}

function ReportForm({
  place,
  onDone,
}: {
  place: PlaceDetail;
  onDone: () => void;
}) {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  const [reason, setReason] = useState<PlaceReportReason | null>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  const chosen = PLACE_REPORT_REASONS.find((r) => r.key === reason) ?? null;
  const ready =
    reason != null && !(NOTE_REQUIRED.has(reason) && note.trim() === "");

  async function send() {
    if (!reason || !ready || sending) return;
    setSending(true);
    try {
      await apiReportPlace(getSupabase(), { placeId: place.id, reason, note });
      toast.success(t("place.report.thanks"));
      onDone();
    } catch (err) {
      // reportEFFailure already said a network, session or server failure;
      // a refusal (4xx) is this sheet's to explain.
      const status = err instanceof EFError ? err.status : null;
      if (status === 429) {
        toast.error(t("place.report.tooMany"));
      } else if (
        status != null &&
        status >= 400 &&
        status < 500 &&
        status !== 401
      ) {
        toast.error(errMsg(err, t("place.report.failed")));
      }
      setSending(false);
    }
  }

  return (
    <div className="px-5 py-2">
      <p className="text-sm font-semibold">{t("place.report.why")}</p>
      <div className="mt-2" role="radiogroup" aria-label="Reason">
        <SettingsGroup flat>
          {PLACE_REPORT_REASONS.map((r, i) => {
            const picked = reason === r.key;
            return (
              <Fragment key={r.key}>
                {i > 0 && <RowDivider />}
                <button
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  onClick={() => setReason(r.key)}
                  className="hover:bg-muted flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition"
                >
                  <span className="min-w-0 flex-1">{t(`place.report.reason.${r.key}`)}</span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                      picked ? "border-foreground" : "border-border",
                    )}
                  >
                    {picked ? (
                      <span className="bg-foreground h-2.5 w-2.5 rounded-full" />
                    ) : null}
                  </span>
                </button>
              </Fragment>
            );
          })}
        </SettingsGroup>
      </div>

      {chosen && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={PLACE_REPORT_NOTE_MAX}
          placeholder={t(`place.report.prompt.${chosen.key}`)}
          aria-label={t(`place.report.prompt.${chosen.key}`)}
          className="border-border bg-card focus:border-foreground/40 mt-3 w-full resize-none rounded-2xl border px-4 py-3 text-sm outline-none"
        />
      )}

      <button
        type="button"
        onClick={() => void send()}
        disabled={!ready || sending}
        className={cn(PRIMARY_BUTTON_CLASS, "mt-5")}
      >
        {sending ? "Sending…" : "Send report"}
      </button>
    </div>
  );
}
