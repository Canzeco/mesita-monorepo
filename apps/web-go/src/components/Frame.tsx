import type { ReactNode } from "react";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import type { Language } from "@/i18n/languages";
import { LanguageSwitch } from "./LanguageSwitch";

/** The one frame of every door: the logo, one column, the language at the foot. */
export function Frame({ language, children }: { language: Language; children: ReactNode }) {
  return (
    <div className="frame">
      <header>
        <MesitaLogo variant="horizontal" className="logo" />
      </header>
      <main>{children}</main>
      <footer>
        <LanguageSwitch language={language} />
      </footer>
    </div>
  );
}
