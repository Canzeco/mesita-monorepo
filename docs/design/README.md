# Design

**How Mesita looks: the brand, the theme, and the design maps of the apps.** The maps say when to use what; token VALUES live in each app's `globals.css`, generated from `assets/brand/brand.json`. A token or pattern change updates the map here in the same PR, or the pattern doesn't ship.

The apps are **web-admin** (Admin, [admin.mesita.ai](https://admin.mesita.ai)), **web-business** (Mesita Business, [business.mesita.ai](https://business.mesita.ai)), **mobile** (the guest app, and the source of the guest look), **web-landing** ([mesita.ai](https://mesita.ai): the landing and the browse-only guest web) and **web-service** (the staff page, [service.mesita.ai](https://service.mesita.ai)). This domain carries a design map for web-admin (§C) and web-landing (§E). The phone's look is [Apps › the mobile app's design system](../apps/mobile-app-design-system.md) and its `theme.ts`. Mesita Business has no design map of its own: it wears the console voice of §C, its look lives in its shell (`apps/web-business/src/components/shell/`) and its `globals.css` tokens, and its page list is §F1. The action colours, one per thing a person does, are in §B2.

## Topics

- [A. The theme law](theme-law.md)
- [B. Brand system — the guide (`brand.json` wins on any disagreement)](brand-system.md)
  - [B1. The Beta tag](brand-beta-tag.md)
  - [B2. Colour — pink, actions, statuses, gradients](brand-colour.md)
  - [B3. Type and voice](brand-type-and-voice.md)
- [C. Design map — web-admin](design-map-web-admin.md)
- [E. Design map — web-landing (mesita.ai)](design-map-web-landing.md)
- F. The console pages — Admin and Mesita Business
  - [F1. The pages](console-pages.md)
  - [F3. The rules every console page holds](console-page-rules.md)
  - [F4. Page notes — Admin, manage pages](console-pages-admin-manage.md)
  - [F4a. Page notes — Admin, configuration pages](console-pages-admin-config.md)
  - [F4b. Page notes — Mesita Business, place and account pages](console-pages-business.md)
  - [F4c. Page notes — Mesita Business, money and guest pages](console-pages-business-money.md)
  - [F5. The kits — what every page inherits](console-kits.md)

The letters are stable because code comments cite them. §D and §F2 name nothing: §D was the design map of the web guest app, `apps/web-consumer`, deleted on 2026-12-07.
