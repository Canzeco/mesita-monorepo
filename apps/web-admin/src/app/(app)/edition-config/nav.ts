import { PencilSimpleLineIcon } from "@phosphor-icons/react/dist/ssr";

// Edition (MESITA-6908): the rules for what a person changes by hand. It sits
// after Creation (how a place is made) and Updation (what refreshes by
// itself). EDITION_PARENT is the Sidebar entry.
export const EDITION_PARENT = {
  href: "/edition-config",
  label: "Edition",
  Icon: PencilSimpleLineIcon,
} as const;
