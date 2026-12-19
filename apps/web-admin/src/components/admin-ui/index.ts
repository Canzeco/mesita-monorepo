// The admin kit (MESITA-3948): every caller imports from
// "@/components/admin-ui" and nowhere deeper. Kit files import each other
// directly, never through this barrel.
// One page template (MESITA-7352): the container and the band are not exported, so a page cannot build its own.
export { ConfigPageLayout, PageTabs } from "./layout";
export { SectionCard, CardGroup, Stat } from "./card";
export { Button, buttonClass } from "./button";
export {
  TextField,
  SearchField,
  TextAreaField,
  TextAreaCell,
  SelectField,
  NumberField,
  NumberCell,
  ReadField,
} from "./field";
export { RegionField } from "./region";
export { FileField } from "./file";
export { Chip, StatusChip, type ChipTone } from "./chip";
export { Notice } from "./notice";
export { Table, THead, TBody, Tr, Th, Td } from "./table";
export { PageErrorState } from "./PageErrorState";
export { Spinner, Skeleton, PageSkeleton, EmptyState } from "./states";
export { ConfirmDialog, ReviewDialog } from "./dialog";
export { type Faq } from "./faq";
export { usePageSave } from "./page-save";
export { Checkbox, Switch, SwitchRow, ChoicePill, Collapsible, CopyIdButton } from "./controls";
export {
  FOCUS_RING_CLASS,
  FOCUS_RING_ON_DARK_CLASS,
  TOUCH_TARGET_CLASS,
  OVERLAY_SURFACE_CLASS,
  DRAWER_SURFACE_CLASS,
} from "./classes";
