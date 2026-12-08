import { Window } from "@/components/window";
import { useT } from "@/lib/i18n/useT";

import { PhotoSignCard } from "../components/photo-sign-card";
import { HEADLINE, VALUE_LINE } from "../model";

/** Asked when the app opens signed out: sign in, or just browse. */
export function WelcomeScreen({ onSignIn, onBrowse }: { onSignIn: () => void; onBrowse: () => void }) {
  const t = useT();
  return (
    <Window label="Welcome to Mesita" onClose={onBrowse}>
      <PhotoSignCard title={t(HEADLINE)} line={t(VALUE_LINE)} onSignIn={onSignIn} secondLabel="Just browse" onSecond={onBrowse} />
    </Window>
  );
}
