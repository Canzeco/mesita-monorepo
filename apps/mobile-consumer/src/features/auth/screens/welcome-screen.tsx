import { Window } from "@/components/window";

import { PhotoSignCard } from "../components/photo-sign-card";
import { HEADLINE, VALUE_LINE } from "../model";

/** Asked when the app opens signed out: sign in, or just browse. */
export function WelcomeScreen({ onSignIn, onBrowse }: { onSignIn: () => void; onBrowse: () => void }) {
  return (
    <Window label="Welcome to Mesita" onClose={onBrowse}>
      <PhotoSignCard title={HEADLINE} line={VALUE_LINE} onSignIn={onSignIn} secondLabel="Just browse" onSecond={onBrowse} />
    </Window>
  );
}
