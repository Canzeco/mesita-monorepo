# Design

**How Mesita looks: the brand, the theme, and the design maps of the apps.** The maps say when to use what; token VALUES live in each app's `globals.css`, generated from `assets/brand/brand.json`. A token or pattern change updates the map here in the same PR, or the pattern doesn't ship.

The apps are **web-admin** (Admin, [admin.mesita.ai](https://admin.mesita.ai)), **web-business** (Mesita Business, [business.mesita.ai](https://business.mesita.ai)), **mobile** (the guest app, and the source of the guest look), **web-landing** ([mesita.ai](https://mesita.ai): the landing and the browse-only guest web) and **web-service** (the staff page, [service.mesita.ai](https://service.mesita.ai)). This domain carries a design map for web-admin (§C) and web-landing (§E). The phone's look is [Apps › the mobile app's design system](../mobile-app/design-system.md) and its `theme.ts`. Mesita Business has no design map of its own: it wears the console voice of §C, its look lives in its shell (`apps/web-business/src/components/shell/`) and its `globals.css` tokens, and its page list is §F1. The action colours, one per thing a person does, are in §B2.

## Topics

- [Design map — web-admin](design-map-web-admin.md)
- [Design map — web-landing ([mesita.ai](https://mesita.ai))](design-map-web-landing.md)
- [The pages](console-pages.md)
- [The rules every console page holds](console-page-rules.md)
- [The kits — what every page inherits](console-kits.md)
