// Limits under a page's one Save (MESITA-7452). Etcetera lists most of them
// and Reservations the two that are its own; both edit through this. A number
// or a switch waits for Save, each row goes out against the version the page
// read, and a refused row stops the run: the rows before it are saved and
// clean, it and the ones after keep their edits.

import { useState } from "react";
import { usePageSave } from "@/components/admin-ui";
import { setLimit, type AdminLimit } from "./actions";

type Draft = { max?: number; enabled?: boolean };

export function useLimits(initial: readonly AdminLimit[]) {
  const [rows, setRows] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const changeOf = (l: AdminLimit): Draft | null => {
    const d = drafts[l.key];
    const change: Draft = {
      ...(d?.max !== undefined && d.max !== l.max ? { max: d.max } : null),
      ...(d?.enabled !== undefined && d.enabled !== l.enabled ? { enabled: d.enabled } : null),
    };
    return Object.keys(change).length > 0 ? change : null;
  };

  const saving = usePageSave("Limits", {
    dirty: rows.some((l) => changeOf(l) !== null),
    save: async () => {
      for (const l of rows) {
        const change = changeOf(l);
        if (!change || !l.updated_at) continue;
        const r = await setLimit(l.key, change, l.updated_at);
        if (!r.ok) return { ok: false, error: `${l.name}. ${r.error}` };
        const { max, enabled, updated_at } = r.limit;
        setRows((all) => all.map((row) => (row.key === l.key ? { ...row, max, enabled, updated_at } : row)));
        setDrafts(({ [l.key]: _saved, ...rest }) => rest);
      }
      return { ok: true };
    },
    discard: () => setDrafts({}),
  });

  return {
    rows: rows.map((l) => ({ ...l, ...changeOf(l) })),
    edit: (key: string, change: Draft) => setDrafts((d) => ({ ...d, [key]: { ...d[key], ...change } })),
    saving,
  };
}
