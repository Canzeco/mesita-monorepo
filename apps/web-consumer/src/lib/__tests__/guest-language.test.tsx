import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SocialRowSentence } from "@/components/consumer/home/SocialRowSentence";
import { createLanguageSaver, type SavedLocale } from "@/i18n/language-saver";

// MESITA-5899: the guest's language layer.

describe("a member's name in a Social row is text", () => {
  it("never restyles the sentence", () => {
    const html = renderToStaticMarkup(
      <SocialRowSentence
        kind="saved"
        who={'<strong>Ana</strong> <img src=x onerror="alert(1)">'}
        place="<em>Cosmo</em>"
      />,
    );
    expect(html).not.toContain("<strong>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<em>");
    expect(html).toContain("&lt;strong&gt;Ana&lt;/strong&gt;");
    expect(html).toContain("&lt;em&gt;Cosmo&lt;/em&gt;");
    // The sentence's own two marked words still are.
    expect(html.match(/<span class="font-semibold underline/g)).toHaveLength(2);
  });
});

/** A save the test answers by hand. */
function deferredSaves() {
  const calls: { locale: SavedLocale; resolve: () => void; reject: () => void }[] = [];
  const save = (locale: SavedLocale) =>
    new Promise<SavedLocale>((resolve, reject) => {
      calls.push({ locale, resolve: () => resolve(locale), reject: () => reject(new Error("refused")) });
    });
  return { calls, save };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function harness(start: SavedLocale) {
  let cached: SavedLocale = start;
  const shown: SavedLocale[] = [];
  const { calls, save } = deferredSaves();
  const onRefused = vi.fn();
  const saver = createLanguageSaver({
    read: () => cached,
    write: (l) => {
      cached = l;
      shown.push(l);
    },
    // The real save writes the server's row into the cache too.
    save: (l) =>
      save(l).then((held) => {
        cached = held;
        shown.push(held);
        return held;
      }),
    onRefused,
  });
  return { saver, calls, shown, onRefused, cached: () => cached };
}

describe("Settings › Language saves one tap at a time", () => {
  it("two quick taps: one save in flight, the last tap saved after it, no step back", async () => {
    const h = harness(null);
    h.saver.choose("es-MX");
    h.saver.choose("pt-BR");
    expect(h.calls.map((c) => c.locale)).toEqual(["es-MX"]);
    h.calls[0].resolve();
    await flush();
    // The first answer never leaves es-MX on screen.
    expect(h.cached()).toBe("pt-BR");
    expect(h.calls.map((c) => c.locale)).toEqual(["es-MX", "pt-BR"]);
    h.calls[1].resolve();
    await h.saver.idle();
    expect(h.cached()).toBe("pt-BR");
    expect(h.shown.at(-1)).toBe("pt-BR");
    expect(h.onRefused).not.toHaveBeenCalled();
  });

  it("taps in between are never sent", async () => {
    const h = harness("en");
    h.saver.choose("es-MX");
    h.saver.choose("pt-BR");
    h.saver.choose(null);
    h.calls[0].resolve();
    await flush();
    h.calls[1]?.resolve();
    await h.saver.idle();
    expect(h.calls.map((c) => c.locale)).toEqual(["es-MX", null]);
    expect(h.cached()).toBe(null);
  });

  it("a refused last tap puts back what the server holds, not the tap before it", async () => {
    const h = harness("en");
    h.saver.choose("es-MX");
    h.saver.choose("pt-BR");
    h.calls[0].reject();
    await flush();
    h.calls[1].reject();
    await h.saver.idle();
    expect(h.cached()).toBe("en");
    expect(h.onRefused).toHaveBeenCalledTimes(1);
  });

  it("an earlier refusal under a newer tap is silent; the newer one lands", async () => {
    const h = harness("en");
    h.saver.choose("es-MX");
    h.saver.choose("pt-BR");
    h.calls[0].reject();
    await flush();
    h.calls[1].resolve();
    await h.saver.idle();
    expect(h.cached()).toBe("pt-BR");
    expect(h.onRefused).not.toHaveBeenCalled();
  });
});
