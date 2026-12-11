"use client";

import { useState } from "react";
import { Search, Sparkles } from "lucide-react";

import { useT } from "@/i18n/useT";
import { openAddPlace } from "../add/open-add-place";

// THE CREATE PAGE (MESITA-6706): a title, one line, and a big search field
// for a place's name. Enter or Create opens the Add a place dialog
// (AddPlaceDialog, mounted once in the shell) already searching for it;
// the dialog finds the place, opens it when Mesita has it, else adds it.
export function CreatePage() {
  const t = useT();
  const [term, setTerm] = useState("");
  return (
    <main className="guest-web flex min-h-dvh w-full flex-col items-center justify-center bg-white px-5 py-16 text-[#141414]">
      <div className="flex w-full max-w-[720px] flex-col items-center text-center">
        {/* THE AI (MESITA-6711, Pato: "mention ai here, an ai will build the
            profile by searching all the web"): a pill over the title, the
            lede says it, and what it gathers sits under the field. */}
        <span className="mb-6 inline-flex h-9 items-center gap-2 rounded-full bg-[#f3f0ff] px-4 text-sm font-bold text-[#5b3fd6]">
          <Sparkles className="h-4 w-4" strokeWidth={2.2} aria-hidden />
          {t("guest.create.aiPill")}
        </span>
        <h1 className="text-[40px] leading-none font-extrabold tracking-[-0.04em] md:text-[56px]">
          {t("guest.create.title")}
        </h1>
        <p className="mt-5 max-w-[520px] text-lg leading-[1.45] text-[#5d5d5d]">
          {t("guest.create.lede")}
        </p>
        <form
          className="mt-10 flex w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white p-2 pl-6 shadow-[0_8px_30px_rgba(0,0,0,0.08)] focus-within:border-[#141414]"
          onSubmit={(e) => {
            e.preventDefault();
            openAddPlace(term.trim());
          }}
          data-create-search
        >
          <Search className="h-6 w-6 shrink-0 text-[#5d5d5d]" strokeWidth={2} aria-hidden />
          <input
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={t("guest.create.placeholder")}
            aria-label={t("guest.create.placeholder")}
            autoFocus
            className="h-14 min-w-0 flex-1 bg-transparent text-xl outline-none placeholder:text-[#9a9a9a]"
          />
          <button
            type="submit"
            className="inline-flex h-14 shrink-0 items-center gap-2 rounded-full bg-[#141414] px-7 text-lg font-bold text-white transition hover:opacity-90 active:scale-[0.98]"
          >
            <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />
            {t("guest.create.go")}
          </button>
        </form>
        <ul className="mt-6 flex flex-wrap justify-center gap-2" aria-label={t("guest.create.gathersLabel")}>
          {(["photos", "menu", "hours", "reviews", "prices", "contact"] as const).map((k) => (
            <li key={k} className="inline-flex h-9 items-center rounded-full bg-[#f5f5f5] px-4 text-sm font-semibold text-[#141414]">
              {t(`guest.create.gathers.${k}`)}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
