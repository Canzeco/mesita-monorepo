# Design

**How Mesita's web apps lay out their screens: which component to use when, the shell every page sits in, the rules a page holds, and the list of every console page.** The brand underneath (colours, fonts, the Beta tag, the light-only law) is [Brand](../brand/README.md); this folder is what each app builds on top of it. Token values live in each app's `src/app/globals.css`, partly generated from `assets/brand/brand.json`. A token or pattern change updates the matching file here in the same PR.

Mesita has seven apps with a look. **Admin** (web-admin, [admin.mesita.ai](https://admin.mesita.ai)) and **Mesita Business** (web-business, [business.mesita.ai](https://business.mesita.ai)) are the two consoles: dense and calm, Admin with pink as accent and Mesita Business with wine, each with one shared kit and a dark side menu that every page inherits. **web-landing** ([mesita.ai](https://mesita.ai)) is two looks in one app: the pink landing kit (`/pricing`, `/terms`, `/privacy`) and the browse-only guest web, which copies the phone's greys inside wine menus: a top bar from `lg`, a phone header below it. The **phone apps** (`apps/mobile`: Mesita, and Mesita Wallet on the same screens) are the source of the guest look; their design system is [Mobile app › Design system](../mobile-app/design-system.md). **web-service** (the staff page, service.mesita.ai) is a small page with its own plain styles, and **web-rewards** (the visits card, rewards.mesita.ai) is another, one column on the design system's tokens; **web-go** (Mesita Go, go.mesita.ai) is one more, one step a screen on the same tokens.

The key idea for the consoles is *one kit*: a page never builds its own card, button, chip, field or banner. It imports them from the app's kit (`apps/web-admin/src/components/admin-ui` in Admin; `components/shell`, `components/ui` and the Monitor frame in Business), and a kit change is its own issue because every page inherits it. In Admin a lint guard enforces this. What each console page does is in [Admins](../admins/README.md) and [Business app](../business-app/README.md); this folder only covers how they look.

## Topics

- [The design system](design-system.md): the one look every app must follow
- [Design canvases and whiteboards](canvases.md): the designs saved in `designs/`, and what each shows
- [The Mesita Wallet canvas](mini-canvas.md): the eight boards of its Wallet, Buy, Pay and Me and a place's card, and what the build takes from them
- [Design map: web-admin](design-map-web-admin.md)
- [Design map: web-landing](design-map-web-landing.md)
- [The console kits](console-kits.md)
- [The rules every console page holds](console-page-rules.md)
- [The console pages](console-pages.md)
