"use client";

// One Save per settings page (Pato, 2026-12-18, MESITA-7452: "why some boxes
// have save button and others not"). Every box on the page registers what it
// holds with `usePageSave`; the page shows one bar, always there, off until
// something changes. Nothing saves on a touch. Dangerous changes are asked
// about once, together, and leaving with unsaved edits asks first.

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore } from "react";
import { ConfirmDialog } from "./dialog";
import { SaveBar } from "./save";
import { type NamedPart, planSave, runSave, type SavePart } from "./save-run";

type View = { dirty: boolean; due: boolean; allBlocked: boolean; saving: boolean };
const CLEAN: View = { dirty: false, due: false, allBlocked: false, saving: false };

/** The page's parts, outside React's state: a run of several saves reads each
 *  part as it is now, never as it was when Save was pressed. */
function createStore() {
  const parts = new Map<string, NamedPart>();
  const listeners = new Set<() => void>();
  let saving = false;
  let view = CLEAN;
  const refresh = () => {
    const all = [...parts.values()];
    const next: View = {
      dirty: all.some((p) => p.dirty && !p.blocked),
      due: all.some((p) => p.due && !p.blocked),
      allBlocked: all.length > 0 && all.every((p) => p.blocked),
      saving,
    };
    if ((Object.keys(next) as (keyof View)[]).every((k) => next[k] === view[k])) return;
    view = next;
    for (const l of listeners) l();
  };
  return {
    put: (id: string, part: NamedPart) => {
      parts.set(id, part);
      refresh();
    },
    remove: (id: string) => {
      parts.delete(id);
      refresh();
    },
    setSaving: (on: boolean) => {
      saving = on;
      refresh();
    },
    all: () => [...parts.values()],
    view: () => view,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

type Store = ReturnType<typeof createStore>;
const PageStore = createContext<Store | null>(null);
const noStore = { subscribe: () => () => {}, view: () => CLEAN };

/**
 * Puts a box under the page's one Save. `name` is how the bar calls it when it
 * is refused. Answers whether the page is saving: every field is off then, so
 * nothing typed during a save is lost.
 */
export function usePageSave(name: string, part: SavePart): boolean {
  const store = useContext(PageStore);
  const id = useId();
  useEffect(() => {
    store?.put(id, { name, ...part });
  });
  useEffect(() => () => store?.remove(id), [store, id]);
  const { subscribe, view } = store ?? noStore;
  return useSyncExternalStore(subscribe, view, view).saving;
}

const LEAVE_QUESTION = "Leave this page? Unsaved changes on this page will be lost.";

/** Closing, reloading or following an in-app link with unsaved edits asks
 *  first. A document capture listener runs before Next's Link handler, and a
 *  cancelled click never reaches it. A jump on this page and a click that
 *  opens a new tab pass; the browser's own Back is not caught. */
function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return;
      if (a.target && a.target !== "_self") return;
      const to = new URL(a.href, location.href);
      if (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search) return;
      if (window.confirm(LEAVE_QUESTION)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/** The page's column and, at its foot, the one Save bar. `ConfigPageLayout
 *  save` renders it; a page never does so itself. */
export function PageSave({ className, children }: { className?: string; children: React.ReactNode }) {
  const [store] = useState(createStore);
  const { dirty, due, allBlocked, saving } = useSyncExternalStore(store.subscribe, store.view, store.view);
  const router = useRouter();
  const [asking, setAsking] = useState<React.ReactNode[] | null>(null);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useLeaveGuard(dirty || saving);

  const run = async () => {
    setAsking(null);
    setError(null);
    setOk(false);
    store.setSaving(true);
    const r = await runSave(store.all);
    store.setSaving(false);
    setError(r.error);
    setOk(!r.error);
    // The FAQs print stored values: read the page again. Every box keeps its state.
    if (r.saved.length) router.refresh();
  };

  const press = () => {
    const asks = planSave(store.all()).run.flatMap((p) => (p.confirm ? [p.confirm] : []));
    if (asks.length) setAsking(asks);
    else void run();
  };

  return (
    <PageStore.Provider value={store}>
      <div className={className}>{children}</div>
      <SaveBar
        loadError={allBlocked ? "load" : null}
        dirty={dirty}
        due={due}
        ok={ok}
        pending={saving}
        error={error}
        onDiscard={() => {
          for (const p of store.all()) if (p.dirty) p.discard();
          setError(null);
          setOk(false);
        }}
        onSave={press}
      />
      <ConfirmDialog
        open={asking !== null}
        danger
        title="Save these changes?"
        body={
          <div className="flex flex-col gap-4">
            {asking?.map((a, i) => (
              <div key={i}>{a}</div>
            ))}
          </div>
        }
        confirmLabel="Save"
        onConfirm={() => void run()}
        onCancel={() => setAsking(null)}
      />
    </PageStore.Provider>
  );
}
