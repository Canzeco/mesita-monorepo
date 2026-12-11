# 4. The layer rule

```txt
app  →  features  →  components · theme · lib · generated
```

- Imports only go down. `app` imports screens from `features/<name>/screens`; its layout files also import `components` (chrome) and `lib` (providers). A route file holds no logic.
- A feature imports `components`, `theme`, `lib`, `generated`, and another feature only through that feature's `index.ts`, which exports hooks, types and rules and never screens. Features are ordered, and a feature imports only features above it in this list: `auth`, `identity`, `place`, `discovery`, `reservations`, `offers`, `wallet`, `pay`, `tickets`, `social`, `notifications`, `settings`, `business` (the Business side, last, so no guest feature may import it). The list (`FEATURES` in `lint/layers.mjs`) names `offers` and `tickets`, which have no folder. So no cycle is possible. The lint zones are generated from that one list.
- `components` imports only `theme`. It never imports a feature, `lib/supabase` or a query.
- `theme.ts` imports only `design-tokens.ts` and `generated/brand.ts`.
- `lib` and `generated` import nothing from `app`, `features` or `components`.
- `lib` reaches upward only by being listened to: `lib/edge.ts` exposes `onRefusal(listener)`, and the `auth` feature subscribes to it to move the gate ([6.1](mobile-app-route-access.md)).

ESLint enforces it with rules it already ships: `import/no-restricted-paths` for the layers, `no-restricted-imports` patterns for "another feature only through its `index.ts`", `import/no-cycle` for cycles, and `no-restricted-syntax` selectors for a color literal or a raw font size outside `theme.ts`, `design-tokens.ts` and `generated/`. Each rule carries its own message naming the rule and the fix ("features/pay may not import features/wallet/queries: import from features/wallet"). The rule and the ordered list are `lint/layers.mjs`. `pnpm lint` also lints `lint/fixture/` (deliberately wrong files, each naming on its first line exactly what must fire, plus allowed ones), so a rule that matches nothing, or too much, fails CI. Inline `eslint-disable` is switched off under `src` altogether. A route file may not import `components`, `lib` or `generated`; layouts and Expo Router's `+` files may. A violation fails CI. This one rule is what keeps the tree in shape as it grows.
