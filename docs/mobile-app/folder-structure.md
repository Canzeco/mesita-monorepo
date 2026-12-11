# 3. Folder structure

```txt
apps/mobile/
  app.config.ts          name, ids, plugins, variants (development · preview · production)
  eas.json               build profiles and update channels
  .eas/workflows/        the Expo Workflows (deliver, step-end, screens, release)
  package.json           own install root (pnpm)
  tsconfig.json          strict; "@/*" → "src/*"
  eslint.config.mjs      expo lint + the layer rule (section 4)
  lint/                  layers.mjs (the rule and FEATURES), the wrong fixture and its checker, sim.mjs, shot.mjs, pair.mjs
  scripts/               with-env.mjs, sync-icons.mjs, the release and step-end scripts
  plugins/               config plugins of our own
  CLAUDE.md              package law (AGENTS.md is generated from it)
  assets/                app icon, splash, Inter, icons
  locales/               the system permission strings per language
  test/                  jest setup and the tests that span the app
  .maestro/              end-to-end flows
  src/
    app/                 ROUTES ONLY. Each file reads its params and renders one screen from a feature.
    features/            THE PRODUCT. One folder per noun (section 5).
    components/          THE DESIGN SYSTEM. Reusable primitives with no knowledge of Mesita's data.
    lib/                 PLUMBING. supabase.ts, edge.ts, query.ts, storage.ts, realtime/, i18n/, toast.ts, report.ts.
    generated/           shared/ (copies of shared rules), business/ (the Business words) and brand.ts. Written by the repo's generators, never by hand.
    design-tokens.ts     the colour and corner-radius scale theme.ts reads (hand-owned)
    theme.ts             tokens: colors, type scale, spacing, radii
    theme.test.ts        its test
```

Five folders and three files under `src` (`design-tokens.ts`, `theme.ts` and its test), each with one job. Nothing else is created at this level.

`app`, `components`, `lib` and `theme.ts` are the names Expo's template, its Supabase guide and its project-structure guide use, with the same jobs. The one deliberate addition is `features/`: role folders (`components`, `screens`, `hooks`, `utils`) turn into hundreds of loose files at this app's size. Each feature keeps Expo's rule inside it: thin route files render screen bodies, with private components beside them. File names are kebab-case, as in the template.
