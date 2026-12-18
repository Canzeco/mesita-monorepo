import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/ssr";

// Objects › Commerces (MESITA-7368, Pato, 2026-12-18): every Commerce
// account, the box inside a place that lets it sell credit. Places are the
// rows above it; a place has one open Commerce account at a time and keeps
// the ended ones. Acting on one stays on Revisions › Activations.
export const COMMERCES_PARENT = { href: "/commerces", label: "Commerces", Icon: CurrencyDollarIcon } as const;
