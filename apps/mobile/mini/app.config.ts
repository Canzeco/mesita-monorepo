import { appConfig } from "../shared/app-config.js";

// Mesita Mini, the guest's own restaurants and nothing else
// (docs/mobile-app/two-apps.md, MESITA-8063). What is its own; the rest of
// its Expo config is shared (shared/app-config.js). It names no other app: it
// never opens or advertises one.
export default appConfig({
  app: "mini",
  slug: "mesita-mini",
  // Empty until the EAS project exists: a local build runs, an EAS build stops.
  projectId: "",
  variants: {
    development: { name: "Mesita Mini Dev", id: "com.mesita.mini.dev", scheme: "mesita-mini-dev" },
    preview: { name: "Mesita Mini", id: "com.mesita.mini", scheme: "mesita-mini" },
    production: { name: "Mesita Mini", id: "com.mesita.mini", scheme: "mesita-mini" },
  },
});
