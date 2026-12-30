import { appConfig } from "../shared/app-config.js";

// Mesita Wallet, the guest's prepaid cards and nothing else
// (docs/mobile-app/two-apps.md, MESITA-8153). What is its own; the rest of
// its Expo config is shared (shared/app-config.js).
//
// The slug, the project id and the bundle ids keep the name this app had
// before it was Mesita Wallet: its Expo project and its App Store record
// already exist under them, and neither can be renamed. No guest sees them.
export default appConfig({
  app: "wallet",
  slug: "mesita-mini",
  projectId: "252e5031-920c-4c29-8174-c5fff365861b",
  variants: {
    development: { name: "Mesita Wallet Dev", id: "com.mesita.mini.dev", scheme: "mesita-wallet-dev" },
    preview: { name: "Mesita Wallet", id: "com.mesita.mini", scheme: "mesita-wallet" },
    production: { name: "Mesita Wallet", id: "com.mesita.mini", scheme: "mesita-wallet" },
  },
});
