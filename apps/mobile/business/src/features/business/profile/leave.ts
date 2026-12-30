import { Alert } from "react-native";

import type { BusinessT } from "../access/words";
import { draftIds, getDraft, setDraft } from "./draft";
import { dirtyNames } from "./model";

// ASK BEFORE A LEAVE THAT DROPS A PROFILE DRAFT (the web's PlaceContext
// guardIntent, MESITA-6369): Switch to Mesita, another place from Places,
// Sign out, Android Back off the place. Cancel stays; Discard clears the
// drafts and carries on. The web's words (dirtySections.ts).

/** The web's question for these dirty section names. */
export function unsavedWords(t: BusinessT, names: string[]): { title: string; body: string } {
  return {
    title: names.length === 1 ? t("profile.unsavedTitleOne", { section: names[0] }) : t("profile.unsavedTitle"),
    body:
      names.length === 0
        ? t("profile.unsavedBody")
        : names.length === 1
          ? t("profile.unsavedBodyOne", { section: names[0] })
          : t("profile.unsavedBodyMany", { sections: names.join(", ") }),
  };
}

/** The places holding a draft of Profile. */
export function unsavedPlaces(): string[] {
  return draftIds();
}

/** Run `go`, first asking while any of `ids` (default: every place) holds a
 *  draft. Returns true when it asked. */
export function guardLeave(t: BusinessT, go: () => void, ids: string[] = unsavedPlaces()): boolean {
  const held = ids.filter((id) => getDraft(id) !== null);
  if (held.length === 0) {
    go();
    return false;
  }
  const names = [
    ...new Set(
      held.flatMap((id) => {
        const d = getDraft(id);
        return d ? dirtyNames(d.form, d.saved) : [];
      }),
    ),
  ];
  const { title, body } = unsavedWords(t, names);
  Alert.alert(title, body, [
    { text: "Cancel", style: "cancel" },
    {
      text: "Discard",
      style: "destructive",
      onPress: () => {
        for (const id of held) setDraft(id, null);
        go();
      },
    },
  ]);
  return true;
}
