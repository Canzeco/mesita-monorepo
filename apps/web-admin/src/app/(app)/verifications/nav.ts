import { SealCheckIcon } from "@phosphor-icons/react/dist/ssr";

// Revisions › Verifications (MESITA-5699; Genesis M2): every "I run this place"
// request still waiting, across places, each with the WhatsApp number to
// write to. It lists; the decision stays on the place's Admin tab in the
// Business app. VERIFICATIONS_PARENT is the Sidebar entry.
export const VERIFICATIONS_PARENT = { href: "/verifications", label: "Verifications", Icon: SealCheckIcon } as const;
