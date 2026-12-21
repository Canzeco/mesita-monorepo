"use client";

// Translation › Consumer and › Business (Pato, 2026-12-18, MESITA-7421): one
// row per text, one column per language, one Save. The model only drafts: a
// draft sits in its box unsaved until somebody reads it and saves.

import { useDeferredValue, useMemo, useRef, useState } from "react";
import { TranslateIcon } from "@phosphor-icons/react";
import {
  Button,
  ChoicePill,
  EmptyState,
  Notice,
  SearchField,
  SectionCard,
  SelectField,
  Table,
  TBody,
  Td,
  TextAreaCell,
  Th,
  THead,
  Tr,
  usePageSave,
} from "@/components/admin-ui";
import { formatCount } from "@/lib/format";
import { saveTexts, translateTexts, type listTexts } from "./actions";
import {
  type Audience,
  changesOf,
  editId,
  type Edits,
  type Language,
  rowId,
  sectionOf,
  sectionsOf,
  shownText,
  TEXT_FILTERS,
  type TextFilter,
  type TextRow,
  withEdit,
} from "./texts";

/** Rows drawn at a time. */
const PAGE = 50;
/** Texts per call to the model, so progress shows and one slow call is short. */
const BATCH = 20;

export function TranslationClient({ audience, initial }: { audience: Audience; initial: Awaited<ReturnType<typeof listTexts>> }) {
  const [rows, setRows] = useState<readonly TextRow[]>(initial.ok ? initial.rows : []);
  const [edits, setEdits] = useState<Edits>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [section, setSection] = useState("");
  const [filter, setFilter] = useState<TextFilter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [drafting, setDrafting] = useState<{ done: number; of: number } | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const stop = useRef(false);

  const needle = useDeferredValue(q).trim().toLowerCase();
  const sections = useMemo(() => sectionsOf(rows), [rows]);
  const inSection = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!section || sectionOf(r).id === section) &&
          (!needle || [r.key, r.en.value, r.es.value].join(" ").toLowerCase().includes(needle)),
      ),
    [rows, section, needle],
  );
  const found = inSection.filter(TEXT_FILTERS.find((f) => f.key === filter)!.has);
  const changes = changesOf(rows, edits);

  const saving = usePageSave("Texts", {
    dirty: changes.length > 0,
    blocked: !initial.ok,
    problem: drafting ? "the translation is still running. Wait for it, or press Stop." : null,
    save: async () => {
      const res = await saveTexts(audience, changes);
      if (!res.ok) return res;
      setRows(res.rows);
      setEdits({});
      setProblems({});
      return { ok: true };
    },
    discard: () => {
      setEdits({});
      setProblems({});
    },
  });
  const busy = saving || drafting !== null;

  const edit = (r: TextRow, language: Language, value: string | null) => {
    setEdits((e) => withEdit(e, r, language, value));
    setProblems((p) => ({ ...p, [editId(r, language)]: "" }));
  };
  /** The Spanish still fits its new English: save it as it is. */
  const keep = (r: TextRow) => {
    setEdits((e) => ({ ...e, [editId(r, "es-MX")]: shownText(r, "es-MX", e) }));
  };

  const translate = async (wanted: readonly TextRow[]) => {
    setDraftError(null);
    stop.current = false;
    setDrafting({ done: 0, of: wanted.length });
    try {
      for (let at = 0; at < wanted.length && !stop.current; at += BATCH) {
        const batch = wanted.slice(at, at + BATCH);
        const res = await translateTexts(audience, batch.map((r) => ({ app: r.app, key: r.key, english: shownText(r, "en", edits) })));
        if (!res.ok) {
          setDraftError(res.error);
          break;
        }
        const byId = new Map(batch.map((r) => [rowId(r), r]));
        setEdits((e) => {
          let next = e;
          for (const d of res.drafts) {
            const r = byId.get(rowId(d));
            if (!r || d.value === null) continue;
            // The same words again still confirm a Spanish whose English changed.
            next = r.englishChanged ? { ...next, [editId(r, "es-MX")]: d.value } : withEdit(next, r, "es-MX", d.value);
          }
          return next;
        });
        setProblems((p) => ({ ...p, ...Object.fromEntries(res.drafts.map((d) => [editId(d, "es-MX"), d.problem ? `The draft ${d.problem}` : ""])) }));
        setDrafting({ done: Math.min(at + BATCH, wanted.length), of: wanted.length });
      }
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : String(e));
    } finally {
      setDrafting(null);
    }
  };

  const pick = (next: () => void) => {
    next();
    setLimit(PAGE);
  };
  // One press translates a list that needs it; a row already drafted is left
  // alone. Never the texts that read the same in both: many stay English on
  // purpose, such as the bottom menu (Pato, MESITA-7437).
  const toTranslate = filter === "missing" || filter === "changed" ? found.filter((r) => !(editId(r, "es-MX") in edits)) : [];
  const apps = [...new Set(sections.map((s) => s.app))];

  if (!initial.ok) return <Notice tone="error">{`Couldn't load the texts: ${initial.error}. Reload the page to try again.`}</Notice>;

  return (
    <>
      <SectionCard
        icon={<TranslateIcon />}
        title="Texts"
        right={
          <span className="text-ds-caption-2 text-ds-muted tabular-nums" aria-live="polite">
            {found.length === rows.length ? formatCount(rows.length) : `${formatCount(found.length)} of ${formatCount(rows.length)}`}
          </span>
        }
      >
        <div className="flex flex-col gap-ds-lg">
          <div className="grid gap-ds-lg sm:grid-cols-2">
            <SelectField label="Section" value={section} onChange={(v) => pick(() => setSection(v))}>
              <option value="">Every section</option>
              {apps.map((app) => (
                <optgroup key={app} label={app}>
                  {sections
                    .filter((s) => s.app === app)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </SelectField>
            <SearchField label="Search" value={q} onChange={(v) => pick(() => setQ(v))} placeholder="Words in English or Spanish" />
          </div>
          <div className="flex flex-wrap items-center gap-ds-sm">
            {TEXT_FILTERS.map((f) => {
              const n = inSection.filter(f.has).length;
              return n === 0 && f.key !== "all" && f.key !== filter ? null : (
                <ChoicePill key={f.key} active={filter === f.key} onClick={() => pick(() => setFilter(f.key))}>
                  {`${f.label} ${formatCount(n)}`}
                </ChoicePill>
              );
            })}
            {drafting ? (
              <>
                <span className="text-ds-muted text-ds-subhead tabular-nums" role="status">{`Translating ${drafting.done} of ${drafting.of}`}</span>
                <Button
                  tone="ghost"
                  size="sm"
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  Stop
                </Button>
              </>
            ) : toTranslate.length ? (
              <Button tone="secondary" size="sm" disabled={busy} onClick={() => void translate(toTranslate)}>
                {`Translate these ${formatCount(toTranslate.length)}`}
              </Button>
            ) : null}
          </div>
          {draftError ? <Notice tone="error">{draftError}</Notice> : null}
          {found.length === 0 ? (
            <EmptyState>Nothing matches.</EmptyState>
          ) : (
            <Table>
              <THead>
                <Tr>
                  <Th>Text</Th>
                  <Th>English</Th>
                  <Th>Spanish</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </Tr>
              </THead>
              <TBody>
                {found.slice(0, limit).map((r) => (
                  <TextTableRow
                    key={rowId(r)}
                    r={r}
                    edits={edits}
                    problem={problems[editId(r, "es-MX")] || null}
                    busy={busy}
                    onEdit={edit}
                    onKeep={keep}
                    onTranslate={(row) => void translate([row])}
                  />
                ))}
              </TBody>
            </Table>
          )}
          {found.length > limit ? (
            <div>
              <Button tone="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                Show more
              </Button>
            </div>
          ) : null}
        </div>
      </SectionCard>
    </>
  );
}

function TextTableRow({
  r,
  edits,
  problem,
  busy,
  onEdit,
  onKeep,
  onTranslate,
}: {
  r: TextRow;
  edits: Edits;
  problem: string | null;
  busy: boolean;
  onEdit: (r: TextRow, language: Language, value: string | null) => void;
  onKeep: (r: TextRow) => void;
  onTranslate: (r: TextRow) => void;
}) {
  const spanishTouched = editId(r, "es-MX") in edits;
  const note = problem ?? (spanishTouched ? null : r.es.value === null ? "Missing" : r.englishChanged ? "English changed" : null);
  // Each language whose box holds something other than the app's own text.
  const resettable = (["en", "es-MX"] as const).filter((l) => {
    const cell = l === "en" ? r.en : r.es;
    return (l === "es-MX" || r.ownEnglish) && cell.original !== null && shownText(r, l, edits) !== cell.original;
  });
  return (
    <Tr>
      <Td className="text-ds-muted text-ds-caption-2 w-40 min-w-32 align-top [overflow-wrap:anywhere]">
        <span className="block pt-ds-md">{r.key}</span>
      </Td>
      <Td className="min-w-64 align-top">
        {r.ownEnglish ? (
          <TextAreaCell ariaLabel={`${r.key}, English`} lang="en" value={shownText(r, "en", edits)} disabled={busy} onChange={(v) => onEdit(r, "en", v)} />
        ) : (
          <p className="text-ds-muted px-ds-md pt-ds-md">{r.en.value}</p>
        )}
      </Td>
      <Td className="min-w-64 align-top">
        <TextAreaCell
          ariaLabel={`${r.key}, Spanish`}
          lang="es-MX"
          invalid={problem !== null}
          value={shownText(r, "es-MX", edits)}
          disabled={busy}
          onChange={(v) => onEdit(r, "es-MX", v)}
        />
        {note ? <p className={`text-ds-caption-2 mt-ds-xs px-ds-md ${problem ? "text-ds-danger" : "text-ds-muted"}`}>{note}</p> : null}
      </Td>
      <Td className="w-28 align-top">
        <div className="flex flex-col items-start gap-ds-xs">
          <Button tone="ghost" size="sm" disabled={busy} onClick={() => onTranslate(r)}>
            Translate
          </Button>
          {r.englishChanged && !spanishTouched ? (
            <Button tone="ghost" size="sm" disabled={busy} onClick={() => onKeep(r)}>
              Keep
            </Button>
          ) : null}
          {resettable.length ? (
            <Button tone="ghost" size="sm" disabled={busy} onClick={() => resettable.forEach((l) => onEdit(r, l, null))}>
              Reset
            </Button>
          ) : null}
        </div>
      </Td>
    </Tr>
  );
}
