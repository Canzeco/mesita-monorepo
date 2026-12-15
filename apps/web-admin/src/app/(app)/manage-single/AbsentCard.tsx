"use client";

// Single Place › Find › a Google Place ID Mesita does not hold yet: what
// Google says about it, and Create.

import { Building, ExternalLink, Play } from "lucide-react";
import { StatePill } from "@/app/(app)/manage-multiple/PlaceFacts";
import { StateIcon } from "@/app/(app)/manage-multiple/StateIcon";
import {
  Button,
  CopyIdButton,
  Notice,
  ReadField,
  SectionCard,
} from "@/components/admin-ui";
import { googleMapsPlaceHref } from "./single-place-lookup";
import type { Note, View } from "./single-place-view";

export function AbsentCard({
  view,
  busy = false,
  disabled = false,
  note = null,
  onCreate,
}: {
  view: Extract<View, { kind: "absent" }>;
  busy?: boolean;
  disabled?: boolean;
  note?: Note | null;
  onCreate?: () => void;
}) {
  const g = view.google;
  return (
    <SectionCard
      title={g?.displayName ?? "Not on Mesita"}
      subtitle={g?.formattedAddress ?? "Mesita holds no place with this Google Place ID."}
      icon={<Building />}
      right={
        <Button
          onClick={onCreate}
          disabled={disabled}
          pending={busy}
          icon={<Play className="h-3.5 w-3.5" />}
        >
          Create
        </Button>
      }
    >
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <ReadField label="On Mesita">
          <StatePill on={false} />
        </ReadField>
        <ReadField label="Google rating">
          {g && g.rating != null
            ? g.userRatingCount != null
              ? `${g.rating.toFixed(1)} · ${g.userRatingCount.toLocaleString()} reviews`
              : g.rating.toFixed(1)
            : "—"}
        </ReadField>
        <ReadField
          label="Google Place ID"
          labelRight={
            <span className="text-muted-foreground flex items-center gap-3 type-label">
              <a
                href={googleMapsPlaceHref(view.googleId)}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-foreground inline-flex items-center gap-0.5 font-medium transition"
              >
                Maps
                <ExternalLink className="h-3 w-3" />
              </a>
              <CopyIdButton id={view.googleId} />
            </span>
          }
        >
          {/* Breaks instead of an ellipsis, so the ID you copy is the ID you see. */}
          <span className="font-mono text-xs break-all">{view.googleId}</span>
        </ReadField>
      </div>
      <p className="text-muted-foreground mt-5 text-sm leading-relaxed">
        Create mints the place from its Google Place ID, starts its build and opens it. Rebuild and
        the rest live on the place.
      </p>
      {/* Why Google said nothing (a failed lookup, or Discovery's rules). */}
      {view.note ? (
        <Notice tone="warning" className="mt-4">
          <span className="break-words">{view.note}</span>
        </Notice>
      ) : null}
      {note ? (
        <p aria-live="polite" className="mt-4 flex items-start gap-2 text-sm">
          <StateIcon state={note.state} />
          <span
            className={
              "min-w-0 break-words " +
              (note.state === "error" ? "text-destructive" : "text-muted-foreground")
            }
          >
            {note.text}
          </span>
        </p>
      ) : null}
    </SectionCard>
  );
}
