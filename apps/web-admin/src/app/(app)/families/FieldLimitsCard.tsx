"use client";

// Categories › Limits (MESITA-4581, Pato 2026-11-21: "two limits. One for on
// create, other for on enrich … LIMITS FOR BOTH FOR EACH FIELD"). How many
// Mesita Families, Presentation characters and Mesita tags the Description
// step keeps on Create and on Enrich, under the hard maximum the database and
// the editor enforce. Saved through the `enricher` config section.

import { Ruler } from "lucide-react";
import { useState } from "react";
import { Notice, NumberCell, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { SectionSaved } from "../enricher-config/CrenupClient";
import { saveFieldLimits, type FieldLimitsPatch } from "./actions";
import type { FieldLimitRow, FieldLimits } from "./highlight";

type Field = keyof FieldLimits;

const ROWS: { field: Field; label: string; unit: string; create: keyof FieldLimitsPatch; enrich: keyof FieldLimitsPatch }[] = [
  { field: "families", label: "Families per place", unit: "families", create: "createFamiliesMax", enrich: "enrichFamiliesMax" },
  { field: "presentation", label: "Presentation length", unit: "characters", create: "createPresentationMaxChars", enrich: "enrichPresentationMaxChars" },
  { field: "tags", label: "Tags per place", unit: "tags", create: "createTagsMax", enrich: "enrichTagsMax" },
];

export function useFieldLimits(limits: FieldLimits) {
  const [saved, setSaved] = useState<FieldLimits>(limits);
  const [draft, setDraft] = useState<FieldLimits>(limits);
  const [pending, setPending] = useState(false);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = ROWS.some(
    (r) => draft[r.field].create !== saved[r.field].create || draft[r.field].enrich !== saved[r.field].enrich,
  );

  function set(field: Field, stage: "create" | "enrich", value: number) {
    setOk(false);
    setDraft((d) => ({ ...d, [field]: { ...d[field], [stage]: value } }));
  }

  /** `stamp` is the row's `updatedAt` as the page last knew it; the answer
   *  carries the one this save wrote (MESITA-5979). */
  async function save(stamp: string | null): Promise<SectionSaved> {
    setPending(true);
    setError(null);
    const patch: FieldLimitsPatch = {};
    for (const r of ROWS) {
      if (draft[r.field].create !== saved[r.field].create) patch[r.create] = draft[r.field].create;
      if (draft[r.field].enrich !== saved[r.field].enrich) patch[r.enrich] = draft[r.field].enrich;
    }
    const res = await saveFieldLimits(patch, stamp).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    setPending(false);
    if (!res.ok) {
      setError(res.error);
      return { ok: false };
    }
    setSaved(draft);
    setOk(true);
    return { ok: true, updatedAt: res.updatedAt };
  }

  function discard() {
    setDraft(saved);
    setError(null);
    setOk(false);
  }

  return { draft, set, dirty, pending, ok, error, save, discard };
}

export function FieldLimitsCard({ editor }: { editor: ReturnType<typeof useFieldLimits> }) {
  const { draft, set, pending, error } = editor;

  return (
    <SectionCard
      icon={<Ruler />}
      title="Limits"
      subtitle={
        <>
          How much the Description step keeps on Create and on Enrich. The AI is asked for
          no more than the limit, and anything over it is dropped on save. Google Update
          writes none of these. Max is the hard ceiling.
        </>
      }
    >
      {/* A phone stacks each field (two inputs side by side fit 375 px); from sm, the table. */}
      <ul className="divide-border mt-4 divide-y sm:hidden">
        {ROWS.map((r) => (
          <LimitStack
            key={r.field}
            label={r.label}
            unit={r.unit}
            row={draft[r.field]}
            disabled={pending}
            onChange={(stage, v) => set(r.field, stage, v)}
          />
        ))}
      </ul>
      <div className="mt-4 hidden sm:block">
        <Table>
          <THead>
            <Tr>
              <Th>Field</Th>
              <Th numeric>Create</Th>
              <Th numeric>Enrich</Th>
              <Th numeric>Max</Th>
            </Tr>
          </THead>
          <TBody>
            {ROWS.map((r) => (
              <LimitRow
                key={r.field}
                label={r.label}
                unit={r.unit}
                row={draft[r.field]}
                disabled={pending}
                onChange={(stage, v) => set(r.field, stage, v)}
              />
            ))}
          </TBody>
        </Table>
      </div>
      {error && (
        <Notice tone="error" className="mt-4">
          {error}
        </Notice>
      )}
    </SectionCard>
  );
}

type LimitProps = {
  label: string;
  unit: string;
  row: FieldLimitRow;
  disabled: boolean;
  onChange: (stage: "create" | "enrich", value: number) => void;
};

function LimitStack({ label, unit, row, disabled, onChange }: LimitProps) {
  return (
    <li className="py-3 first:pt-0">
      <p className="text-sm font-medium">
        {label}
        <span className="text-muted-foreground type-label ml-2 font-normal">{unit}</span>
      </p>
      <div className="mt-2 grid grid-cols-3 items-end gap-2">
        <div className="flex flex-col gap-1">
          <span aria-hidden className="text-muted-foreground type-label">
            Create
          </span>
          <NumberCell
            ariaLabel={`${label}, Create`}
            value={row.create}
            min={row.min}
            max={row.max}
            disabled={disabled}
            onChange={(v) => onChange("create", v)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span aria-hidden className="text-muted-foreground type-label">
            Enrich
          </span>
          <NumberCell
            ariaLabel={`${label}, Enrich`}
            value={row.enrich}
            min={row.min}
            max={row.max}
            disabled={disabled}
            onChange={(v) => onChange("enrich", v)}
          />
        </div>
        <div className="flex flex-col gap-1 text-right">
          <span className="text-muted-foreground type-label">Max</span>
          <span className="text-muted-foreground flex h-11 items-center justify-end text-sm tabular-nums">
            {row.max}
          </span>
        </div>
      </div>
    </li>
  );
}

function LimitRow({ label, unit, row, disabled, onChange }: LimitProps) {
  return (
    <Tr>
      <Td>
        {label}
        <span className="text-muted-foreground type-label ml-2">{unit}</span>
      </Td>
      <Td className="text-right">
        <NumberCell
          ariaLabel={`${label}, Create`}
          value={row.create}
          min={row.min}
          max={row.max}
          disabled={disabled}
          onChange={(v) => onChange("create", v)}
          className="ml-auto"
        />
      </Td>
      <Td className="text-right">
        <NumberCell
          ariaLabel={`${label}, Enrich`}
          value={row.enrich}
          min={row.min}
          max={row.max}
          disabled={disabled}
          onChange={(v) => onChange("enrich", v)}
          className="ml-auto"
        />
      </Td>
      <Td numeric className="text-muted-foreground">
        {row.max}
      </Td>
    </Tr>
  );
}
