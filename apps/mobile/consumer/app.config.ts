import { appConfig } from "../shared/app-config.js";

// Mesita, the guest's app (docs/mobile-app/two-apps.md). What is its own; the
// rest of its Expo config is shared with Mesita Business (shared/app-config.ts).
export default appConfig({
  app: "consumer",
  slug: "mesita-mobile-consumer",
  projectId: "e1be2458-e8f7-4626-9828-51eee49bc592",
  variants: {
    development: { name: "Mesita Dev", id: "com.mesita.consumer.dev", scheme: "mesita-dev" },
    preview: { name: "Mesita", id: "com.mesita.consumer", scheme: "mesita" },
    production: { name: "Mesita", id: "com.mesita.consumer", scheme: "mesita" },
  },
  otherSchemes: { development: "mesita-business-dev", preview: "mesita-business", production: "mesita-business" },
});
