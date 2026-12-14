"use client";

// Edition (MESITA-6908): the rules for what a person changes by hand.
//
// Four cards and one Save: the two safety checks, the kinds they refuse, the
// photo limits, then what the checks refused. The save sends only the keys
// that changed with the stamp the page loaded; a stale stamp is refused 409
// and nothing is written. `dirty` gates on loadError, so a failed read can
// never overwrite the live settings (MESITA-737).
//
// The refusals card is the one list on a Configurations page (Pato,
// 2026-12-14): a count and the newest rows, never the photo or the text.

import { useMemo, useState } from "react";
import { Images, ListX, ShieldCheck, Tags } from "lucide-react";
import {
  Chip,
  EmptyState,
  FaqCard,
  Notice,
  NumberField,
  SectionCard,
  Stat,
  SwitchRow,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { KnobState, SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { formatDateTime } from "@/lib/format";
import { getEditionConfig, updateEditionConfig } from "./actions";
import {
  categoryLabel,
  changedKeys,
  doorLabel,
  type EditionCategory,
  type EditionConfig,
  type EditionLimits,
  type EditionRefusals,
} from "./catalog";
import { EDITION_FAQS } from "./faqs";

export function EditionClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
  initialLimits,
  initialCategories,
  initialRefusals,
}: {
  initialConfig: EditionConfig;
  initialUpdatedAt: string | null;
  loadError: string | null;
  initialLimits: EditionLimits;
  initialCategories: EditionCategory[];
  initialRefusals: EditionRefusals;
}) {
  const [limits, setLimits] = useState(initialLimits);
  const [categories, setCategories] = useState(initialCategories);
  const [refusals, setRefusals] = useState(initialRefusals);
  const { cfg, setCfg, saved, setOk, pending, error, loadBlocked, ok, updatedAt, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getEditionConfig,
    onLoaded: (r) => {
      setLimits(r.limits);
      setCategories(r.categories);
      setRefusals(r.refusals);
    },
  });

  const changes = useMemo(() => changedKeys(cfg, saved), [cfg, saved]);
  const dirty = Object.keys(changes).length > 0;
  const patch = (next: Partial<EditionConfig>) => {
    setCfg((c) => ({ ...c, ...next }));
    setOk(false);
  };
  const toggle = (key: string, on: boolean) =>
    patch({
      refused_categories: on
        ? [...cfg.refused_categories.filter((c) => c !== key), key]
        : cfg.refused_categories.filter((c) => c !== key),
    });

  const checksOff = !cfg.check_photos && !cfg.check_text;
  const noneRefused = cfg.refused_categories.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        icon={<ShieldCheck />}
        title="Safety checks"
        subtitle="What a person uploads or types is sent to OpenAI's moderation before it is stored or shown. If the check cannot run, the edit is refused with “Try again”."
      >
        <div className="mt-5 grid gap-3">
          <SwitchRow
            label="Check uploaded photos"
            hint="A place's photos from Business, on the web and the phone, and a guest's profile photo. A refused photo is not stored; the person reads “This photo can't be used. Try another one.”"
            state={<KnobState kind="enforced" reason="business-place-photo-upload and consumer-profile-update read it on every upload." />}
            checked={cfg.check_photos}
            pending={pending}
            onCheckedChange={(check_photos) => patch({ check_photos })}
          />
          <SwitchRow
            label="Check edited text"
            hint="A place's Presentation and menu names, and a guest's name. A refused text is not saved."
            state={<KnobState kind="enforced" reason="business-place-update and consumer-profile-update read it on every save." />}
            checked={cfg.check_text}
            pending={pending}
            onCheckedChange={(check_text) => patch({ check_text })}
          />
        </div>
      </SectionCard>

      <SectionCard
        icon={<Tags />}
        title="Which kinds are refused"
        subtitle="An edit is refused when OpenAI flags it for a kind that is on. On a photo OpenAI judges only the kinds marked Photos and text; the rest apply to text."
      >
        {noneRefused && !checksOff ? (
          <Notice tone="warning" className="mt-4">
            No kind is on: the checks refuse nothing and make no call.
          </Notice>
        ) : null}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {categories.map((c) => {
            const { label, hint } = categoryLabel(c.key);
            return (
              <SwitchRow
                key={c.key}
                label={label}
                hint={hint}
                state={<Chip tone="neutral">{c.photos ? "Photos and text" : "Text only"}</Chip>}
                checked={cfg.refused_categories.includes(c.key)}
                pending={pending}
                disabled={checksOff}
                onCheckedChange={(on) => toggle(c.key, on)}
              />
            );
          })}
        </div>
      </SectionCard>

      <SectionCard
        icon={<Images />}
        title="Photo limits"
        subtitle="What a place may upload by hand. A guest's profile photo is shrunk by the app to 512 px and capped by its bucket at 2 MB."
      >
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <NumberField
            label="Largest photo · MB"
            value={cfg.max_photo_mb}
            min={limits.max_photo_mb.min}
            max={limits.max_photo_mb.max}
            disabled={pending}
            onChange={(max_photo_mb) => patch({ max_photo_mb })}
            hint="A bigger file is refused before it is read. The photo bucket itself takes 8 MB at most."
          />
          <NumberField
            label="Most photos in a gallery"
            value={cfg.max_gallery_photos}
            min={limits.max_gallery_photos.min}
            max={limits.max_gallery_photos.max}
            disabled={pending}
            onChange={(max_gallery_photos) => patch({ max_gallery_photos })}
            hint="A hand save with more photos is refused. Enrich keeps its own number."
          />
        </div>
      </SectionCard>

      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok}
        onClick={() => saveWith(() => updateEditionConfig(changes, updatedAt))}
        loadError={loadBlocked ? (error ?? "Failed to load Edition settings") : null}
      />
      {error && <Notice>{error}</Notice>}

      <RefusalsCard refusals={refusals} />
      <FaqCard items={EDITION_FAQS} />
    </div>
  );
}

function RefusalsCard({ refusals }: { refusals: EditionRefusals }) {
  const n = (v: number | null) => (v === null ? "–" : v.toLocaleString("en-US"));
  return (
    <SectionCard
      id="refusals"
      icon={<ListX />}
      title="Refusals"
      subtitle="Each edit a check refused: who, where, which check and why. The photo or the text itself is never kept."
    >
      {refusals.error ? (
        <Notice className="mt-4">Couldn&apos;t read the refusals: {refusals.error}</Notice>
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Stat label={`Refused · last ${refusals.days} days`} value={n(refusals.refused)} hint="OpenAI flagged a kind that is on." />
            <Stat
              label={`Could not be checked · last ${refusals.days} days`}
              value={n(refusals.unavailable)}
              hint="The check did not answer, so the person was told to try again."
            />
          </div>
          {refusals.latest.length === 0 ? (
            <EmptyState>No edit has been refused yet.</EmptyState>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <Table>
                <THead>
                  <Tr>
                    <Th>When</Th>
                    <Th>Edit</Th>
                    <Th>Result</Th>
                    <Th>Place</Th>
                    <Th>Account</Th>
                  </Tr>
                </THead>
                <TBody>
                  {refusals.latest.map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap">{formatDateTime(r.created_at)}</Td>
                      <Td>{doorLabel(r.door)}</Td>
                      <Td>
                        {r.outcome === "refused"
                          ? r.categories.map((c) => categoryLabel(c).label).join(", ") || "Refused"
                          : "Could not be checked"}
                      </Td>
                      <Td>{r.place_name ?? r.place_id ?? "–"}</Td>
                      <Td className="font-mono text-xs">{r.user_id ?? "–"}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}
