// @vitest-environment happy-dom
// MESITA-6052 (money: the card handed back is the one selected to pay).
// An unknown save outcome may infer the new card only against a baseline
// list; a throw inside onSaved never makes the form call it again; two taps
// confirm one SetupIntent.
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  setup: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({ useLazyBrowserSupabase: () => () => ({}) }));
vi.mock("@/lib/api/cards", () => ({
  apiListCards: () => api.list(),
  apiStartCardSetup: () => api.setup(),
  CARD_REFUSAL: { setup_failed: "Couldn't start." },
}));
vi.mock("@stripe/stripe-js", () => ({
  loadStripe: async () => ({
    elements: () => ({ create: () => ({ mount: () => {}, on: () => {}, destroy: () => {} }) }),
    confirmSetup: () => api.confirm(),
  }),
}));

import { useAddCard } from "./AddCardSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Form = ReturnType<typeof useAddCard>;
let form: Form;
function Harness({ onSaved, known }: { onSaved: (id: string) => void; known?: readonly string[] }) {
  const f = useAddCard({ active: true, onSaved, knownCardIds: known });
  const { mountRef } = f;
  useEffect(() => {
    form = f;
  });
  return <div ref={mountRef} />;
}

let root: Root;
let host: HTMLElement;
const onSaved = vi.fn();
async function open(known?: readonly string[], saved: (id: string) => void = onSaved) {
  await act(async () => root.render(<Harness onSaved={saved} known={known} />));
  expect(form.phase.kind).toBe("ready");
}
async function save() {
  await act(async () => {
    await form.save().catch(() => {});
  });
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  onSaved.mockReset();
  api.setup.mockResolvedValue({ publishable_key: "pk_test", client_secret: "seti_secret" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("unknown outcome", () => {
  it("never passes an old card for the new one when the opening list failed", async () => {
    api.list.mockRejectedValueOnce(new Error("offline"));
    await open();
    api.confirm.mockRejectedValue(new Error("connection dropped"));
    api.list.mockResolvedValue({ cards: [{ id: "pm_old" }] });
    await save();
    expect(onSaved).not.toHaveBeenCalled();
    expect(form.inlineError).toBe("Couldn't save the card. Try again.");
    expect(form.phase.kind).toBe("ready");
  });

  it("hands back the card that landed against a known baseline", async () => {
    api.list.mockResolvedValueOnce({ cards: [{ id: "pm_old" }] });
    await open();
    api.confirm.mockRejectedValue(new Error("connection dropped"));
    api.list.mockResolvedValue({ cards: [{ id: "pm_old" }, { id: "pm_new" }] });
    await save();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith("pm_new");
  });
});

describe("onSaved", () => {
  it("runs once even when it throws", async () => {
    const throwing = vi.fn(() => {
      throw new Error("caller broke");
    });
    await open(["pm_old"], throwing);
    api.confirm.mockResolvedValue({ setupIntent: { payment_method: "pm_new" } });
    api.list.mockResolvedValue({ cards: [{ id: "pm_old" }, { id: "pm_other" }] });
    await save();
    expect(throwing).toHaveBeenCalledTimes(1);
    expect(throwing).toHaveBeenCalledWith("pm_new");
    expect(api.list).not.toHaveBeenCalled();
  });
});

describe("concurrent taps", () => {
  it("two saves from one render confirm one SetupIntent and hand back one card", async () => {
    await open(["pm_old"]);
    let finish: (v: unknown) => void = () => {};
    api.confirm.mockReturnValue(new Promise((r) => (finish = r)));
    const same = form;
    await act(async () => {
      const a = same.save();
      const b = same.save();
      finish({ setupIntent: { payment_method: "pm_new" } });
      await Promise.all([a, b]);
    });
    expect(api.confirm).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith("pm_new");
  });
});
