import { createLucideIcon } from "lucide-react";

// A HUNGRY SMILE for Consumer (MESITA-6874, Pato: "maybe hungry smile"):
// happy closed eyes and a grin with the tongue out, in lucide's 24px line
// style so it sits beside the other menu icons. Lucide has no such face.
export const Yum = createLucideIcon("yum", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "face" }],
  ["path", { d: "M7.5 10c.6-1.1 2.4-1.1 3 0", key: "eye-l" }],
  ["path", { d: "M13.5 10c.6-1.1 2.4-1.1 3 0", key: "eye-r" }],
  ["path", { d: "M7.5 14c1.2 1.4 2.8 2 4.5 2s3.3-.6 4.5-2", key: "smile" }],
  ["path", { d: "M12.5 16v1.2a1.75 1.75 0 0 0 3.5 0v-1.9", key: "tongue" }],
]);
