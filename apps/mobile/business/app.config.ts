import { appConfig } from "../shared/app-config.js";

// Mesita Business, a place's app (docs/mobile-app/two-apps.md). What is its
// own; the rest of its Expo config is shared with Mesita (shared/app-config.ts).
export default appConfig({
  app: "business",
  slug: "mesita-business",
  // Written here once Pato runs `eas init` in business/ (MESITA-6833); until
  // then the app runs locally and exports, and an EAS build of it stops with
  // Expo's own "project not configured" message.
  projectId: "",
  variants: {
    development: { name: "Mesita Business Dev", id: "com.mesita.business.dev", scheme: "mesita-business-dev" },
    preview: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
    production: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
  },
  otherSchemes: { development: "mesita-dev", preview: "mesita", production: "mesita" },
});
