import { ToggleRightIcon } from "@phosphor-icons/react/dist/ssr";

// Capabilities (MESITA-7700): the four switches that hide a whole product
// everywhere. CAPABILITIES_PARENT is the Sidebar entry, directly under Account.
export const CAPABILITIES_PARENT = {
  href: "/capabilities",
  label: "Capabilities",
  Icon: ToggleRightIcon,
} as const;
