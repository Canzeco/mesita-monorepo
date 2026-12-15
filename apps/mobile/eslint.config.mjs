import expoConfig from "eslint-config-expo/flat.js";
import { defineConfig, globalIgnores } from "eslint/config";

import { layers } from "./lint/layers.mjs";

export default defineConfig([
  // Copies written by the repo's generators are checked by sync-shared and tsc;
  // the fixture is wrong on purpose and is linted by lint/check-fixture.mjs.
  globalIgnores(["**/dist/*", "**/.expo/*", "**/src/generated/*", "lint/fixture/*", "**/node_modules/*"]),
  expoConfig,
  layers(),
  // Both apps resolve @/ through the workspace tsconfig (shared/src, and Business's own folder).
  { settings: { "import/resolver": { typescript: { project: "tsconfig.json" } } } },
]);
