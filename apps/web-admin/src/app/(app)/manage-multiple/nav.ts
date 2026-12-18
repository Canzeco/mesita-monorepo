import { BuildingsIcon } from "@phosphor-icons/react/dist/ssr";

// Objects › Multiple Places — the bulk tool: one list of places and the writes
// over it (MESITA-7363). The one-place sibling is Single Place. THE ROUTE IS
// FROZEN at /manage-multiple: a rename never reaches a URL.
export const MULTIPLE_PLACES_PARENT = {
  href: "/manage-multiple",
  label: "Multiple Places",
  Icon: BuildingsIcon,
} as const;
