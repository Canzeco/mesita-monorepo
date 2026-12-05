"use client";

// The place as guests see it (MESITA-3103), the same phone admin's Preview
// draws: packages/place-profile over the saved row. Since MESITA-3136 it
// opens in a modal from Profile's Preview button.

import { Component, type ReactNode } from "react";
import { Info } from "lucide-react";
import { useT } from "@/i18n/useT";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { PlaceProfile } from "@mesita/place-profile";
import { usePlaceContext } from "@/components/place-manage/PlaceContext";
import { memberPreviewDetail } from "./member-preview";

export function PlacePreview() {
  const { place, profile, isDirty } = usePlaceContext();
  const t = useT();
  const enriched =
    place.enriched === true ||
    (typeof place.enriched_at === "string" && place.enriched_at.trim() !== "");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {enriched ? null : <PreviewNote tone="info">{t("profile.previewEnriching")}</PreviewNote>}
      {isDirty ? <PreviewNote tone="warning">{t("profile.previewUnsaved")}</PreviewNote> : null}
      <PreviewBoundary name={place.name}>
        <MemberPhone
          place={place}
          tags={profile.tags}
        />
      </PreviewBoundary>
    </div>
  );
}

/** A line above the phone, in its status box: blue says how the profile is
 *  made, amber that the draft is not in it yet. */
function PreviewNote({ tone, children }: { tone: "info" | "warning"; children: ReactNode }) {
  const box =
    tone === "info"
      ? "bg-status-blue text-status-blue-foreground"
      : "bg-status-amber text-status-amber-foreground";
  return (
    <p className={`${box} flex shrink-0 items-start gap-2 rounded-xl px-3 py-2 text-sm`}>
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function MemberPhone({
  place,
  tags,
}: {
  place: Parameters<typeof memberPreviewDetail>[0];
  tags: Parameters<typeof memberPreviewDetail>[1];
}) {
  const detail = memberPreviewDetail(place, tags);
  return (
    <div className="member-phone border-border mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col overflow-hidden border md:rounded-3xl md:shadow-elev">
      <PlaceProfile
        place={detail}
        scrollLabel="Member profile preview"
      />
    </div>
  );
}

function PreviewFallback({
  name,
  onRetry,
}: {
  name: string;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <div
      role="alert"
      className="border-destructive/30 bg-destructive/5 mx-auto flex w-full max-w-md flex-col gap-3 rounded-3xl border px-6 py-10 text-center"
    >
      {name ? <p className="font-display min-w-0 text-lg font-semibold break-words">{name}</p> : null}
      <p className="text-destructive">{t("profile.previewFailed")}</p>
      <button
        type="button"
        onClick={onRetry}
        className={`border-border bg-card hover:bg-muted mx-auto inline-flex h-11 items-center rounded-full border px-5 text-sm font-semibold transition ${FOCUS_RING_CLASS}`}
      >
        Try again
      </button>
    </div>
  );
}

class PreviewBoundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <PreviewFallback
          name={this.props.name}
          onRetry={() => this.setState({ failed: false })}
        />
      );
    }
    return this.props.children;
  }
}
