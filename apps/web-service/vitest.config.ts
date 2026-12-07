import path from "node:path";
import { defineConfig } from "vitest/config";

// "@/…" is this app's src, as in tsconfig.json: a test can import a component
// that imports by that name (MESITA-5830).
export default defineConfig({
  resolve: {
    alias: [{ find: "@", replacement: path.resolve(__dirname, "src") }],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
