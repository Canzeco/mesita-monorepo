"use client";

// The Profile draft (MESITA-7019 split it out of PlaceSection.tsx): the form,
// what is saved, which boxes are dirty, and the one saver that sends them.

import { useMemo, useState } from "react";
import type { AdminPlace } from "../actions";
import { usePlaceContext } from "../PlaceContext";
import { useSectionSaver } from "../useSectionDirty";
import { useLanguage, useT } from "@/i18n/useT";
import { boxToPatch, DAYS, type Day, type DayHours, type Form, placeToForm, sliceEqual, weekdayName } from "./profile-form";

export function usePlaceForm(place: AdminPlace) {
  const { profile } = usePlaceContext();
  const t = useT();
  const { language } = useLanguage();
  const limits = profile.fieldLimits;
  const [form, setForm] = useState<Form>(() => placeToForm(place));
  const [saved, setSaved] = useState<Form>(form);

  const dirtyBasics = useMemo(
    () =>
      !sliceEqual(
        {
          description: form.description,
          tags: form.tags.join(","),
          family_keys: form.family_keys.join(","),
        },
        {
          description: saved.description,
          tags: saved.tags.join(","),
          family_keys: saved.family_keys.join(","),
        },
      ),
    [
      form.description,
      form.tags,
      form.family_keys,
      saved.description,
      saved.tags,
      saved.family_keys,
    ],
  );
  const dirtyTime = useMemo(
    () => !sliceEqual(form.hours, saved.hours),
    [form.hours, saved.hours],
  );
  const dirtyChannels = useMemo(
    () =>
      !sliceEqual(
        { channels: form.channels, phone: form.phone },
        { channels: saved.channels, phone: saved.phone },
      ),
    [form.channels, form.phone, saved.channels, saved.phone],
  );
  const placeDirty = dirtyBasics || dirtyTime || dirtyChannels;

  // Three boxes, ONE patch. Only the dirty ones contribute, so a save never
  // rewrites columns nobody touched — which matters for Basics in particular,
  // where re-sending an untouched `description` would count as an operator
  // overwrite of Enricher output.
  useSectionSaver(
    "place",
    placeDirty,
    () => {
      const parts: Record<string, unknown>[] = [];
      // A half-typed time would save the day as closed (MESITA-4900).
      const half = dirtyTime
        ? DAYS.find((d) => !form.hours[d].closed && [form.hours[d], ...form.hours[d].more].some((r) => !r.open || !r.close))
        : undefined;
      if (half) {
        return { kind: "invalid" as const, error: t("profile.hoursBothTimes", { day: weekdayName(half, language) }) };
      }
      if (dirtyBasics) parts.push(boxToPatch("basics", form, place.id, limits, saved));
      if (dirtyTime) parts.push(boxToPatch("time", form, place.id, limits));
      if (dirtyChannels)
        parts.push(boxToPatch("channels", form, place.id, limits));
      if (parts.length === 0) return { kind: "clean" as const };
      return {
        kind: "patch" as const,
        patch: Object.assign({}, ...parts) as Record<string, unknown>,
      };
    },
    (fresh) => {
      const next = placeToForm(fresh);
      setForm(next);
      setSaved(next);
    },
    () => {
      const next = placeToForm(place);
      setForm(next);
      setSaved(next);
    },
  );

  const set = <K extends keyof Form>(k: K, val: Form[K]) =>
    setForm((f) => ({ ...f, [k]: val }));
  const setChannel = (key: string, val: string) =>
    setForm((f) => ({ ...f, channels: { ...f.channels, [key]: val } }));
  const setDay = (d: Day, patch: Partial<DayHours>) =>
    setForm((f) => ({
      ...f,
      hours: { ...f.hours, [d]: { ...f.hours[d], ...patch } },
    }));

  return { form, limits, set, setChannel, setDay };
}
