import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { Modal } from "react-native";

import { Window } from "@/components/window";
import { signGateCopy } from "@/generated/shared/lib/anonymous-gate";
import { useLocale } from "@/lib/i18n/useT";
import { closeSignGate, keepSignIntent, useSignGate } from "@/lib/sign-gate";

import { useGate, useSignInHref } from "../hooks";
import { rememberTarget } from "../target";
import { PhotoSignCard } from "./photo-sign-card";

// SIGN IN FIRST, ASKED NOT FORCED (MESITA-5511, the web's SignGateModal,
// MESITA-4288): a guest without an account who taps Save, Reserve, an offer
// or a person, or whose call the table gates, gets this card where they
// stand. Only Sign in goes to sign-in, keeping where they were (and a
// pending Save) for after; Not now leaves them on the screen.
export function SignGate() {
  const gate = useSignGate();
  const { member } = useGate();
  const signInHref = useSignInHref();
  const router = useRouter();
  const here = usePathname();
  const locale = useLocale();

  // A card asked before sign-in finished never shows to a member.
  useEffect(() => {
    if (member && gate) closeSignGate();
  }, [member, gate]);

  const copy = signGateCopy(gate?.reason ?? "plain", locale);
  const signIn = () => {
    if (!gate) return;
    rememberTarget(gate.path ?? here);
    keepSignIntent(gate.intent);
    closeSignGate();
    router.push(signInHref);
  };

  return (
    <Modal visible={gate !== null && !member} transparent animationType="fade" onRequestClose={closeSignGate}>
      <Window label={copy.title} onClose={closeSignGate}>
        <PhotoSignCard title={copy.title} line={copy.line} onSignIn={signIn} secondLabel="Not now" onSecond={closeSignGate} />
      </Window>
    </Modal>
  );
}
