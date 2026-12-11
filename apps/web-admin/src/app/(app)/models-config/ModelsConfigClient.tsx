"use client";

import { useId, useState, useTransition } from "react";
import { Cpu } from "lucide-react";
import { Notice, SectionCard, SelectField } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { updateEnricherModelSettings, updateModelsConfig } from "./actions";
import {
  ENRICHER_PERPLEXITY_PRESETS,
  OPENAI_CHAT_MODELS,
  changedEnricherFields,
  memoDirty,
  runSave,
  tierLabel,
  withMemo,
  type EnricherModelSettings,
  type ModelsConfig,
} from "./types";

// Models (MESITA-2126): one card, one row per AI job that actually runs, each
// named by the job and the model behind it. Two stores behind one Save —
// Memo's model on models_config, the Enricher's on enrichment_config — saved
// as independent halves by runSave (types.ts). The dead knobs (Edge Functions,
// Ojo) are not shown; see the types.ts header for what still rides the blob.

const UNAVAILABLE = "unavailable";
// Wide enough that the longest web-search preset is read whole at desktop;
// the full row width on a phone (MESITA-5698).
const CONTROL = "w-full min-w-0 sm:w-80";

// `id` names the control the row's label is for. A row with nothing to pick
// (or whose control did not load) has no id, and its name is plain text.
function JobRow({
  id,
  label,
  usedBy,
  note,
  children,
}: {
  id?: string;
  label: string;
  usedBy: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
      <div className="min-w-0">
        {id ? (
          <label htmlFor={id} className="text-sm font-medium">
            {label}
          </label>
        ) : (
          <p className="text-sm font-medium">{label}</p>
        )}
        <p className="text-muted-foreground type-label leading-relaxed">{usedBy}</p>
        {note ? (
          <p className="text-muted-foreground type-label leading-relaxed">{note}</p>
        ) : null}
      </div>
      <div className={CONTROL}>{children}</div>
    </div>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground type-eyebrow pt-5 pb-1">{children}</p>
  );
}

// A fixed model: its name under the label on a phone, beside it from sm. A
// long id breaks inside its row instead of widening the card.
function ReadOnlyRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm">{label}</dt>
      <dd
        className={
          value === null
            ? "text-muted-foreground text-sm"
            : "min-w-0 font-mono text-sm break-words sm:text-right"
        }
      >
        {value ?? UNAVAILABLE}
      </dd>
    </div>
  );
}

function Unavailable() {
  return <span className="text-muted-foreground text-sm">{UNAVAILABLE}</span>;
}

export function ModelsConfigClient({
  initialConfig,
  initialEnricher,
  initialUpdatedAt,
  loadError,
}: {
  /** null when the load failed — the page then shows "unavailable", never defaults. */
  initialConfig: ModelsConfig | null;
  initialEnricher: EnricherModelSettings | null;
  /** The row's stamp at load; each save sends it and adopts the next (MESITA-5979). */
  initialUpdatedAt: string | null;
  loadError: string | null;
}) {
  const ids = useId();
  const loaded = initialConfig !== null && initialEnricher !== null;
  const [cfg, setCfg] = useState(initialConfig);
  const [saved, setSaved] = useState(initialConfig);
  const [enricher, setEnricher] = useState(initialEnricher);
  const [savedEnricher, setSavedEnricher] = useState(initialEnricher);
  const [stamp, setStamp] = useState(initialUpdatedAt);
  const [pending, startTransition] = useTransition();
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [enricherError, setEnricherError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<{ models: boolean; enricher: boolean }>({
    models: false,
    enricher: false,
  });
  const [ok, setOk] = useState(false);

  const busy = pending || !loaded;
  const dirty =
    !!cfg &&
    !!saved &&
    !!enricher &&
    !!savedEnricher &&
    (memoDirty(saved, cfg) ||
      Object.keys(changedEnricherFields(savedEnricher, enricher)).length > 0);

  const edited = () => {
    setOk(false);
    setSavedNote({ models: false, enricher: false });
  };
  const setMemo = (patch: Partial<ModelsConfig["memo"]>) => {
    edited();
    setCfg((c) => (c ? withMemo(c, patch) : c));
  };
  const patchEnricher = (patch: Partial<EnricherModelSettings>) => {
    edited();
    setEnricher((s) => (s ? { ...s, ...patch } : s));
  };

  const save = () => {
    if (!cfg || !saved || !enricher || !savedEnricher) return;
    setModelsError(null);
    setEnricherError(null);
    startTransition(async () => {
      const out = await runSave(
        { savedModels: saved, nextModels: cfg, savedEnricher, nextEnricher: enricher, stamp },
        { updateModels: updateModelsConfig, updateEnricher: updateEnricherModelSettings },
      );
      setStamp(out.stamp);
      if (out.modelsSaved) {
        setSaved(out.savedModels);
        setCfg(out.savedModels);
      }
      if (out.enricherSaved) {
        setSavedEnricher(out.savedEnricher);
        setEnricher(out.savedEnricher);
      }
      setModelsError(out.modelsError);
      setEnricherError(out.enricherError);
      setSavedNote({ models: out.modelsSaved, enricher: out.enricherSaved });
      setOk(!out.modelsError && !out.enricherError);
    });
  };

  // memo.model is a free string; one off the catalog is shown as what it is.
  const memoModels: { value: string; label: string }[] =
    cfg && !(OPENAI_CHAT_MODELS as readonly string[]).includes(cfg.memo.model)
      ? [
          { value: cfg.memo.model, label: `${cfg.memo.model} (current, not in list)` },
          ...OPENAI_CHAT_MODELS.map((m) => ({ value: m, label: m })),
        ]
      : OPENAI_CHAT_MODELS.map((m) => ({ value: m, label: m }));

  // One tier since MESITA-3966: the row names the model it runs (the saved
  // enricher model, MESITA-6529), nothing to pick.
  const tierRow = (row: "writing" | "photos") => (
    <p className="text-sm">{tierLabel(row, cfg?.enricher.model)}</p>
  );

  const id = (k: string) => `${ids}-${k}`;

  return (
    <SectionCard
      icon={<Cpu />}
      title="AI jobs"
      subtitle="Two choices: the model Discovery chat answers with, and the web-search preset the Enricher uses. A change applies from the next run and changes what each run costs."
    >
      {loadError && (
        <Notice tone="error" className="mt-4">
          {loadError}
        </Notice>
      )}

      <GroupLabel>Discovery</GroupLabel>
      <div className="divide-border divide-y">
        <JobRow
          id={cfg ? id("memo-model") : undefined}
          label="Discovery chat"
          usedBy="Memo, the chat on Home › Chat."
        >
          {cfg ? (
            <SelectField
              id={id("memo-model")}
              value={cfg.memo.model}
              disabled={busy}
              onChange={(model) => setMemo({ model })}
            >
              {memoModels.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </SelectField>
          ) : (
            <Unavailable />
          )}
        </JobRow>
      </div>
      {modelsError && (
        <Notice tone="error" className="mt-4">
          {`Couldn't save Discovery chat: ${modelsError}.${
            savedNote.enricher ? " Enricher changes were saved." : ""
          }`}
        </Notice>
      )}

      <GroupLabel>Enricher</GroupLabel>
      <div className="divide-border divide-y">
        <JobRow
          label="Enricher writing"
          usedBy="Writes each place's description and ranks its photos."
        >
          {enricher ? tierRow("writing") : <Unavailable />}
        </JobRow>
        <JobRow
          label="Enricher photos"
          usedBy="Reads each photo while a place is enriched."
        >
          {enricher ? tierRow("photos") : <Unavailable />}
        </JobRow>
        <JobRow
          id={enricher ? id("search") : undefined}
          label="Enricher web search"
          usedBy="Finds a place's links and press while it is enriched."
        >
          {enricher ? (
            <SelectField
              id={id("search")}
              value={enricher.perplexityPreset}
              disabled={busy}
              onChange={(v) =>
                patchEnricher({
                  perplexityPreset: v as EnricherModelSettings["perplexityPreset"],
                })
              }
            >
              {ENRICHER_PERPLEXITY_PRESETS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
          ) : (
            <Unavailable />
          )}
        </JobRow>
      </div>
      {enricherError && (
        <Notice tone="error" className="mt-4">
          {`Couldn't save Enricher web search: ${enricherError}.${
            savedNote.models ? " Discovery chat changes were saved." : ""
          }`}
        </Notice>
      )}

      <GroupLabel>Not editable here</GroupLabel>
      <p className="text-muted-foreground type-label">
        Stored in config, not editable here; changing the index model needs a re-index.
      </p>
      <dl className="divide-border mt-1 divide-y">
        <ReadOnlyRow label="Place search index" value={cfg ? cfg.embeddings.model : null} />
        <ReadOnlyRow
          label="Enricher (writing, photos, sorting)"
          value={cfg ? cfg.enricher.model : null}
        />
      </dl>

      {/* One save for the whole card, inside it (docs/design/design-map-web-admin.md, skeleton (a)). */}
      <div className="border-border mt-5 border-t">
        <SaveRow
          pending={pending}
          dirty={dirty}
          ok={ok}
          onClick={save}
          loadError={loaded ? null : (loadError ?? "Failed to load Models config")}
        />
        {ok && !dirty && (
          <p className="text-muted-foreground type-label mt-2 leading-relaxed">
            Saved. Discovery chat uses it from the next message; Enricher from the
            next place enriched.
          </p>
        )}
      </div>
    </SectionCard>
  );
}
