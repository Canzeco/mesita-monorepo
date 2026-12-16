import { appConfig } from "../shared/app-config.js";

// Mesita Business, a place's app (docs/mobile-app/two-apps.md). What is its
// own; the rest of its Expo config is shared with Mesita (shared/app-config.js).
export default appConfig({
  app: "business",
  slug: "mesita-business",
  projectId: "d4c4f5e1-c66a-40d2-9e11-1b328fc2313d",
  variants: {
    development: { name: "Mesita Business Dev", id: "com.mesita.business.dev", scheme: "mesita-business-dev" },
    preview: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
    production: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
  },
  otherSchemes: { development: "mesita-dev", preview: "mesita", production: "mesita" },
});
