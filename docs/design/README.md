# Design

> **Four action colours, one per thing a person does (MESITA-5560).** Buy Credits is green (#00D66F, ink words), Pay Bill is sky blue (#38BDF8, ink words), Reserve is red (#DA3743, white words), Mesita Business is near-black (#1A0708, page-ground words). `assets/brand/brand.json` `color.action` names them; the table is in §B.

**How Mesita looks — the brand, the theme, and the design maps of the three apps.** A 📚 Docs domain page governed by KADLC — Pato owns it; agents mirror every shipped change here the same session; on any conflict, Rules win. The maps say when to use what; token VALUES live in each app's `globals.css`. A token or pattern change updates the map here in the same session, or the pattern doesn't ship.

The apps on main are **web-admin** (Admin, [admin.mesita.ai](https://admin.mesita.ai)), **web-business** (the Business Console, [business.mesita.ai](https://business.mesita.ai)), **mobile-consumer** (the guest app; the web guest app, web-consumer, was deleted by MESITA-6289), **web-landing** ([mesita.ai](http://mesita.ai)) and **web-visit** (the staff proof page, [service.mesita.ai](http://service.mesita.ai)). This page carries a design map for web-admin (§C) and web-landing (§E); §D, web-consumer's map, went with that app, and the phone's look is Docs › Apps › A2 and its `theme.ts`. The Business Console has no design map of its own: it wears the console voice of §C, its look lives in its shell (`apps/web-business/src/components/shell/`) and its `globals.css` tokens, which MESITA-5673 sets, and its page list is §F1.

## Topics

- [A. The theme law](theme-law.md)
- [B. Brand system — the guide (`brand.json` wins on any disagreement)](brand-system.md)
- [C. Design map — web-admin](design-map-web-admin.md)
- [E. Design map — web-landing (mesita.ai)](design-map-web-landing.md)
- [F. Design pass — every console page, its brief and its rules](design-pass.md)
  - [F1. The pages](design-pass-pages.md)
  - [F2. The brief every page session receives](design-pass-brief.md)
  - [F3. The rules of the pass](design-pass-rules.md)
  - [F4. The log](design-pass-log.md)
