"use client";

import { Trans } from "react-i18next";
import { useT } from "@/i18n/useT";

/** A word in the sentence that names a door (MESITA-2608): bold and
 *  underlined, the underline thin and a step down so it reads as a link, not
 *  a strike. */
export const LINK_WORD_CLASS =
  "font-semibold underline decoration-1 underline-offset-2 decoration-foreground/40";

/** IN THE GUEST'S LANGUAGE (MESITA-5818): one sentence of the catalogs,
 *  `home.social.row.<kind>`, the name and the place its two marked words,
 *  since a language may put them in another order ("A Ana le gustó Cosmo").
 *
 *  A NAME IS TEXT (MESITA-5899): the member's name and the place's name are
 *  escaped before the sentence's own marks are read, so a name with markup
 *  in it ("<strong>Ana</strong>") shows as those characters and never
 *  restyles the row. */
export function SocialRowSentence({
  kind,
  who,
  place,
}: {
  kind: string;
  who: string;
  place: string;
}) {
  const t = useT();
  return (
    <Trans
      t={t}
      i18nKey={`home.social.row.${kind}`}
      values={{ who, place }}
      tOptions={{ interpolation: { escapeValue: true } }}
      components={{
        who: <span className={LINK_WORD_CLASS} />,
        place: <span className={LINK_WORD_CLASS} />,
      }}
    />
  );
}
