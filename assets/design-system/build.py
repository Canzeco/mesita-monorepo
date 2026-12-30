#!/usr/bin/env python3
"""The Mesita design system, the one source for every app's look (rules/README.md §2,
docs/design/design-system.md).

This file IS the system: the tokens, every component's preview (static HTML and CSS)
and its spec. Run it to write the files the viewer shows:

    python3 assets/design-system/build.py <empty output folder outside the repo>

It also rewrites assets/design-system/tokens.json, the committed tokens an app reads.
Change the look here, never in tokens.json and never only in the viewer."""
import json, re, shutil
from pathlib import Path

import sys

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if len(sys.argv) != 2:
    sys.exit("usage: python3 assets/design-system/build.py <empty output folder outside the repo>")
OUT = Path(sys.argv[1]).resolve() / "project"
if REPO in OUT.parents:
    sys.exit("the output folder must be outside the repo: it holds markdown the repo does not allow")
ICONS = REPO / "apps/mobile/shared/assets/icons"
if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True)
ORDER = []


def w(path, text):
    p = OUT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def icon(name, size=20, stroke=2):
    s = (ICONS / f"{name}.svg").read_text()
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S).strip()
    s = re.sub(r'width="\d+" height="\d+"', f'width="{size}" height="{size}"', s, count=1)
    s = re.sub(r'stroke-width="[\d.]+"', f'stroke-width="{stroke}"', s, count=1)
    s = s.replace('stroke="#000"', 'stroke="currentColor"').replace('fill="#000"', 'fill="currentColor"')
    return s.replace("<svg ", '<svg aria-hidden="true" style="flex:none" ', 1)


def c(name, value, usage):
    return {"name": name, "value": value, "usage": usage}


# ------------------------------------------------------------------ tokens
pink = {
    "50": ("#fef2f4", "The soft pink ground: a tinted button, a selected row, a voucher card."),
    "100": ("#fee4e9", "A pink tile's ground; small lines on a dark card."),
    "200": ("#ffccd6", "Pink words on dark: the selected item of the dark bar."),
    "500": ("#fb2b7b", "THE Mesita pink: the logo and the main button's fill. Dark words on it (5.2:1), never white (3.66:1)."),
    "600": ("#e10069", "Pink as text on paper (4.77:1): a link, a plain button, the lit tab. Also the pressed main button."),
    "700": ("#bb0056", "Pink words on pink-50 (5.9:1): a tinted button, a badge."),
    "950": ("#47071f", "The selected pill on the dark bar; a raised surface on dark."),
}
colors = [
    c("page", "#f2f2f2", "The grouped ground behind cards and lists."),
    c("paper", "#ffffff", "Cards, lists, bars, sheets. The default ground."),
    c("fill", "#efefef", "A quiet filled control on paper: a chip at rest, a grey button, a segmented track."),
    c("fill-strong", "#e5e5e5", "A loading placeholder; the unreached part of a progress bar."),
    c("separator", "#e6e6e6", "The hairline: between rows, under a bar, around a card. 1px, never thicker."),
    c("border", "#dbdbdb", "The outline of a field and of a control that needs an edge."),
    c("ink", "#1a0708", "Mesita's dark: text, icons, the dark bar and the dark button. A warm near-black, 18.2:1 on paper."),
    c("muted", "#5d5d5d", "Second-level text: a row's second line, a caption, an eyebrow. 6.7:1 on paper."),
    c("faint", "#8a8a8a", "A chevron, a placeholder mark, a resting tab icon. Icons only (3.5:1), never text."),
    c("on-dark", "#ffffff", "Words and icons on ink."),
    c("on-dark-muted", "rgba(255, 255, 255, 0.72)", "Second-level words on ink."),
    *[c(f"pink-{k}", v, u) for k, (v, u) in pink.items()],
    c("tint", "{pink-500}", "The one accent. The main button's fill, a switch that is on, a selected mark, a count."),
    c("on-tint", "{ink}", "Words and icons on tint. Dark, never white."),
    c("tint-text", "{pink-600}", "Pink text on paper and page: a link, a plain button, the lit tab, Back."),
    c("tint-soft", "{pink-50}", "The tinted button's fill; a selected row."),
    c("tint-soft-text", "{pink-700}", "Words on tint-soft."),
    c("buy-credits", "#00d66f", "Vouchers and Buy Credits: a voucher card's fill, the Discounts button, the Buy Credits mark. The green means prepaid credits and nothing else."),
    c("on-buy-credits", "#0a0a0a", "Words and icons on buy-credits. Dark, never white (10.6:1)."),
    c("buy-credits-wash", "#bdefd2", "The Buy Credits tile, a voucher badge, a sold-out voucher card."),
    c("buy-credits-ink", "#0f4d2c", "Words on buy-credits-wash (7.6:1)."),
    c("special-credits", "#e9c46a", "A Special voucher: its card's fill and nothing else. The gold means a Special voucher."),
    c("on-special-credits", "#0a0a0a", "Words and icons on special-credits. Dark, never white (11.8:1)."),
    c("special-credits-wash", "#f6e7bf", "A Special voucher card that cannot be bought now."),
    c("special-credits-ink", "#5c4407", "Words on special-credits-wash (7.5:1)."),
    c("bid-credits", "#2563eb", "Bid Credits: its mark and its button. The blue means a bid and nothing else."),
    c("on-bid-credits", "#ffffff", "Words and icons on bid-credits (5.2:1)."),
    c("bid-credits-wash", "#c7dbff", "A bid's soft pill and a bid badge."),
    c("bid-credits-ink", "#1e3a8a", "Words on bid-credits-wash (7.5:1)."),
    # The ground of a place's card (MESITA-8097): the place's own colour, on its
    # card and in the picker, never anywhere else. The keys are CARD_COLORS.
    c("place-card-pink", "{pink-100}", "A place's card, pink: one of the eight grounds a place picks from. Also a place with no colour yet. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-peach", "#fde9d6", "A place's card, peach: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-yellow", "#fbf1cf", "A place's card, yellow: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-green", "#d9f2e4", "A place's card, green: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-teal", "#d8f1ee", "A place's card, teal: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-blue", "#d9e7fb", "A place's card, blue: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-lilac", "#e9e0fb", "A place's card, lilac: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("place-card-grey", "#eceef1", "A place's card, grey: one of the eight grounds a place picks from. Words on it are ink, muted or buy-credits-ink."),
    c("gift-credits-wash", "#e2d4fb", "Gift Credits: its tile and a gift badge. The purple means a gift and nothing else."),
    c("gift-credits-ink", "#43217a", "Words on gift-credits-wash (9.5:1), and the Gift Credits mark under a white icon."),
    c("status-green", "#dcfce7", "It worked: Confirmed, Completed, Received."),
    c("status-green-ink", "#016630", "Words on status-green (6.5:1)."),
    c("status-amber", "#fef3c6", "Waiting on someone: Pending, In progress, Processing, Sent."),
    c("status-amber-ink", "#7b3306", "Words on status-amber (8.1:1)."),
    c("status-blue", "#dbeafe", "Under way, nothing to do: Calling; Paid, bonus pending."),
    c("status-blue-ink", "#193cb8", "Words on status-blue (7.2:1)."),
    c("status-grey", "{fill}", "Over, nothing lost: Cancelled, Expired, Refunded."),
    c("status-grey-ink", "{muted}", "Words on status-grey (5.7:1)."),
    c("status-red", "#ffe2e2", "It did not go through: Declined, Failed, Disputed."),
    c("status-red-ink", "#9f0712", "Words on status-red (6.9:1)."),
    c("danger", "#e31418", "An error's words and a destructive action's words on paper (4.6:1)."),
    c("positive", "#00813a", "Open, a gain, credits given back, in words (5.2:1 on paper)."),
    c("star", "#fabc00", "A rating's star. An icon only."),
    c("premier-gold", "#e9c46a", "Premier's own pages. The one colour outside pink, white and dark that is a product's own. The Premier pill on a card is pink."),
    c("premier-ink", "#141414", "Words on premier-gold."),
    c("bar", "rgba(255, 255, 255, 0.92)", "A translucent bar over content: the tab bar, a nav bar while scrolled."),
    c("dim", "rgba(0, 0, 0, 0.4)", "Behind a window."),
    c("scrim", "rgba(0, 0, 0, 0.55)", "Under white words on a photo."),
    c("switch-off", "#e5e5e5", "An off switch's track."),
    # The map (Search): drawn under every guest's search, never anywhere else.
    c("map-land", "#f8f8f7", "The map's land."),
    c("map-water", "#b9dcf5", "The map's water."),
    c("map-water-label", "#5d87a8", "A sea's or a lake's name on the map."),
    c("map-poi", "#f1f1ef", "A block the map marks as a place of interest."),
    c("map-park", "#cdeec4", "A park; also the map's box while its tiles load."),
    c("map-cover", "#e2f2da", "Natural land cover."),
    c("map-road", "{paper}", "A road's fill."),
    c("map-road-edge", "#e4e4e2", "A road's edge."),
    c("map-highway-edge", "#d9d9d6", "A highway's edge."),
    c("map-label", "#9a9a9a", "A road's name."),
    c("map-area-label", "#7a7a7a", "A district's name."),
    c("map-pin", "{ink}", "A place's pin and its name."),
    c("map-pin-offer", "{gift-credits-ink}", "The dot of a place that is Premier or sells credits. Purple."),
    c("map-pin-selected", "{tint}", "The dot the guest picked. Pink."),
    c("map-pin-label-off", "{muted}", "The name under a pin that is not selected."),
    c("map-you", "{bid-credits}", "The you-are-here dot, ringed in paper. Blue."),
    # Third-party marks: each company's own colour, only inside that company's own mark
    # (a logo, a card network, a share target). Never a fill, a word or a button.
    c("mark-apple", "#000000", "Apple's mark: Sign in with Apple, Apple Pay, Apple Calendar."),
    c("mark-google-blue", "#4285f4", "Google's G, blue part."),
    c("mark-google-red", "#ea4335", "Google's G, red part."),
    c("mark-google-yellow", "#fbbc05", "Google's G, yellow part; a Google review's earned star."),
    c("mark-google-green", "#34a853", "Google's G, green part."),
    c("mark-google-maps", "#1a73e8", "Google Maps' pin and Google Calendar's ink."),
    c("mark-google-calendar-blue", "#1967d2", "Google Calendar's deep blue."),
    c("mark-google-calendar-green", "#188038", "Google Calendar's green."),
    c("mark-outlook", "#0078d4", "Outlook's mark, front."),
    c("mark-outlook-blue", "#28a8ea", "Outlook's mark, blue."),
    c("mark-outlook-sky", "#50d9ff", "Outlook's mark, sky."),
    c("mark-outlook-deep", "#0364b8", "Outlook's mark, deep."),
    c("mark-outlook-night", "#14447d", "Outlook's mark, night."),
    c("mark-visa", "#1434cb", "Visa's mark on a saved card."),
    c("mark-mastercard-red", "#eb001b", "Mastercard's left circle."),
    c("mark-mastercard-yellow", "#f79e1b", "Mastercard's right circle."),
    c("mark-mastercard-orange", "#ff5f00", "Mastercard's overlap."),
    c("mark-amex", "#006fcf", "American Express's mark on a saved card."),
    c("mark-stripe", "#635bff", "Stripe's mark."),
    c("mark-instagram", "#e4405f", "Instagram's one-colour glyph."),
    c("mark-instagram-yellow", "#feda75", "Instagram's gradient, first stop."),
    c("mark-instagram-orange", "#fa7e1e", "Instagram's gradient, second stop."),
    c("mark-instagram-pink", "#d62976", "Instagram's gradient, third stop."),
    c("mark-instagram-purple", "#962fbf", "Instagram's gradient, fourth stop."),
    c("mark-instagram-blue", "#4f5bd5", "Instagram's gradient, last stop."),
    c("mark-facebook", "#0866ff", "Facebook's mark."),
    c("mark-whatsapp", "#25d366", "WhatsApp's mark on Share."),
    c("mark-messages", "#34c759", "Messages' and Phone's mark on Share and Contact."),
    c("mark-uber-eats", "#06c167", "Uber Eats' mark on a place's links."),
    c("mark-opentable", "#da3743", "OpenTable's mark on a place's links."),
]


def st(name, size, line, weight, usage, **kw):
    d = {"name": name, "fontSize": f"{size}px", "lineHeight": f"{line}px", "fontWeight": weight, "usage": usage}
    d.update(kw)
    return d


text_styles = [
    st("large-title", 34, 41, 700, "A top-level screen's title, left, under the bar: Home, Search, Pay, Me.", letterSpacing="-0.4px", sample="Discover"),
    st("title-1", 28, 34, 700, "A feature card's title; a page's one statement.", letterSpacing="-0.3px", sample="Tables worth the trip"),
    st("title-2", 22, 28, 700, "A section's heading over a list or a shelf.", letterSpacing="-0.2px", sample="Near you"),
    st("title-3", 20, 25, 600, "A card's title when it leads a group.", sample="Taquería Orinoco"),
    st("headline", 17, 22, 600, "A row's label that leads, a bar's title, a button's word.", sample="Reserve"),
    st("body", 17, 22, 400, "Running text and a row's label.", sample="A table for two on Friday at 8:30."),
    st("callout", 16, 21, 400, "A line that explains, under a title.", sample="Buy credits ahead and get a bonus."),
    st("subhead", 15, 20, 400, "A row's second line; a place's facts.", sample="Taco restaurant · Tecnológico"),
    st("footnote", 13, 18, 400, "Help under a group; a table's header.", sample="You can change this later."),
    st("caption-1", 12, 16, 400, "A caption, a status, a badge.", sample="Opens at 13:00"),
    st("caption-2", 11, 13, 400, "The floor: a tab bar's label, a count. Nothing is smaller.", sample="Search"),
    st("eyebrow", 13, 18, 600, "The uppercase muted line over a large title or a feature card.", letterSpacing="0.02em", sample="FRIDAY 19 DECEMBER"),
]
NUM = "MX$1,250"
money = [
    st("money-huge", 56, 60, 700, "Pay Bill's one big amount. Tabular figures.", letterSpacing="-1.5px", sample=NUM),
    st("money-large", 44, 48, 700, "A ticket's one big value; the credit on a card.", letterSpacing="-1px", sample=NUM),
    st("money-title", 28, 34, 700, "A number that leads a cell: a stat, a total.", letterSpacing="-0.3px", sample=NUM),
    st("money-line", 17, 22, 600, "An amount in a row. Tabular figures.", sample=NUM),
]
tokens = {
    "name": "Mesita", "version": 2,
    "meta": {"source": "github", "repo": "Canzeco/mesita-monorepo", "package": "apps/mobile",
             "note": "Structure and behaviour from the guest app's primitives; look redesigned on 2026-12-19: Apple-plain type and shapes, pink, white and dark.",
             "paths": {"tokens": ["assets/brand/brand.json", "apps/mobile/shared/src/theme.ts"], "fonts": ["apps/mobile/shared/assets/fonts"], "assets": ["assets/brand/svg"]},
             "synced": "2026-12-19"},
    "color": {"themes": [{"id": "light", "name": "Light"}], "tokens": colors},
    "type": {
        "fonts": [
            {"family": "Inter", "file": "fonts/Inter_400Regular.ttf", "weight": "400", "style": "normal"},
            {"family": "Inter", "file": "fonts/Inter_600SemiBold.ttf", "weight": "600", "style": "normal"},
            {"family": "Inter", "file": "fonts/Inter_700Bold.ttf", "weight": "700", "style": "normal"},
            {"family": "Outfit", "file": "fonts/Outfit_700Bold.ttf", "weight": "700", "style": "normal"},
        ],
        "families": {"sans": "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", Inter, system-ui, sans-serif", "wordmark": "Outfit, system-ui, sans-serif"},
        "groups": [
            {"name": "Text", "family": "sans", "styles": text_styles},
            {"name": "Money", "family": "sans", "styles": money},
            {"name": "Wordmark", "family": "wordmark", "styles": [st("wordmark", 30, 30, 700, "The word Mesita set as type. Nothing else is set in Outfit.", letterSpacing="-0.9px", sample="mesita.")]},
        ],
    },
    "spacing": {"tokens": [
        c("space-xs", "4px", "Between a label and its second line."),
        c("space-sm", "8px", "Between an icon and its word; between two buttons."),
        c("space-md", "12px", "Between a row's parts."),
        c("space-lg", "16px", "The page margin and a row's side padding."),
        c("space-xl", "20px", "A card's padding."),
        c("space-2xl", "24px", "Between groups."),
        c("space-3xl", "32px", "Between sections; above a large title."),
        c("size-row", "44px", "The smallest row and touch target."),
        c("size-button", "50px", "The main button's height."),
        c("size-button-small", "30px", "The small capsule in a row (Reserve, Buy)."),
    ]},
    "radius": {"tokens": [
        c("radius-xs", "6px", "A segmented control's segment; a tiny mark."),
        c("radius-sm", "8px", "A row's icon square; a segmented control's track."),
        c("radius-md", "12px", "A field, a button inside a card, a small tile."),
        c("radius-lg", "16px", "A grouped list; a tile."),
        c("radius-xl", "22px", "A card: a place, a feature, a window, a sheet's top."),
        c("radius-full", "9999px", "A capsule: every standalone button, a chip, a badge, a status."),
    ]},
    "shadow": {"tokens": [
        c("shadow-card", "0 1px 2px rgba(0, 0, 0, 0.04), 0 4px 16px rgba(0, 0, 0, 0.06)", "A card that sits on paper or over a map. On the grey page a card needs no shadow."),
        c("shadow-float", "0 2px 8px rgba(0, 0, 0, 0.12), 0 12px 32px rgba(0, 0, 0, 0.12)", "What floats: a window, the toast, a control over the map."),
        c("shadow-stack", "0 -3px 10px rgba(26, 8, 8, 0.16)", "A place's card in a stack: cast up, on the card it covers. Nowhere else."),
        c("shadow-segment", "0 1px 3px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.04)", "The lit segment of a segmented control; a switch's knob."),
    ]},
    "opacity": {"tokens": [
        c("opacity-disabled", "0.4", "A control that is off."),
        c("opacity-pressed", "0.7", "A pressed plain or tinted control."),
    ]},
}
w("tokens.json", json.dumps(tokens, indent=1))
(OUT / "fonts").mkdir()
for f in ["Inter_400Regular.ttf", "Inter_600SemiBold.ttf", "Inter_700Bold.ttf", "Outfit_700Bold.ttf", "OFL.txt"]:
    shutil.copy(REPO / "apps/mobile/shared/assets/fonts" / f, OUT / "fonts" / f)

# ------------------------------------------------------------------ previews
BASE = """*{box-sizing:border-box}html,body{margin:0}
body{padding:16px;background:var(--page);color:var(--ink);font-family:var(--font-sans);font-size:17px;line-height:22px;-webkit-font-smoothing:antialiased}
button,input{font:inherit;color:inherit}
.row{display:flex;flex-wrap:wrap;gap:var(--space-md);align-items:center}
.wrap{display:flex;flex-wrap:wrap;gap:var(--space-2xl);align-items:flex-start}
.phone{width:375px;max-width:100%}
.cap{font-size:13px;line-height:18px;font-weight:600;color:var(--muted);margin:0 0 var(--space-sm)}
.paper{background:var(--paper)}
:focus-visible{outline:2px solid var(--tint-text);outline-offset:2px}
"""
BTN = """
.btn{min-height:var(--size-button);display:inline-flex;gap:var(--space-sm);align-items:center;justify-content:center;padding:0 var(--space-2xl);border-radius:var(--radius-full);border:0;font-size:17px;line-height:22px;font-weight:600;cursor:pointer;background:none;color:var(--tint-text)}
.btn:active{opacity:var(--opacity-pressed)}
.primary{background:var(--tint);color:var(--on-tint)}
.dark{background:var(--ink);color:var(--on-dark)}
.tinted{background:var(--tint-soft);color:var(--tint-soft-text)}
.grey{background:var(--fill);color:var(--ink)}
.buy{background:var(--buy-credits);color:var(--on-buy-credits)}
.bid{background:var(--bid-credits);color:var(--on-bid-credits)}
.destructive{color:var(--danger)}
.small{min-height:var(--size-button-small);padding:0 var(--space-lg);font-size:15px;line-height:20px;font-weight:700}
.btn[disabled]{opacity:var(--opacity-disabled);cursor:default}
"""


def comp(name, group, height, css, body, doc, src=None, sub=""):
    ORDER.append(name)
    subattr = f' subtitle="{sub}"' if sub else ""
    w(f"components/{name}/preview.html", f"""<!-- @dsCard group="{group}" height={height}{subattr} -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{name}</title>
<style>
{BASE}{css}</style>
</head>
<body>
{body}
</body>
</html>
""")
    note = f"\n\nA static rendition in HTML and CSS. Structure and behaviour follow `apps/mobile/shared/src/{src}`; the look is this system's." if src else "\n\nA static rendition in HTML and CSS, new in this system."
    lines = doc.strip().split("\n", 1)
    w(f"components/{name}/README.md", lines[0] + note + ("\n" + lines[1] if len(lines) > 1 else "") + "\n")


# ---- Actions
comp("Button", "Actions", 200, BTN + """
.spin{width:18px;height:18px;border-radius:50%;border:2px solid rgba(26,7,8,.25);border-top-color:var(--on-tint);animation:turn 1s linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
body{background:var(--paper)}
""", f"""<div class="row">
<button class="btn primary">Continue</button><button class="btn dark">Pay MX$1,250</button><button class="btn tinted">Change</button><button class="btn grey">Cancel</button><button class="btn">Not now</button><button class="btn destructive">Delete account</button>
</div>
<div class="row" style="margin-top:16px">
<button class="btn primary">{icon('calendar-check', 18, 2.25)}Reserve</button><button class="btn primary small">Reserve</button><button class="btn buy small">Buy</button><button class="btn bid small">Bid</button><button class="btn grey small">Open</button><button class="btn primary" disabled>Continue</button><button class="btn primary" aria-busy="true" aria-label="Saving"><span class="spin"></span></button>
</div>""", """
The one button: a capsule, 50px tall, with a 17px semibold word.

| Kind | Fill | Words | Use |
| --- | --- | --- | --- |
| `primary` | `tint` | `on-tint` (dark, never white) | The screen's one main action. |
| `dark` | `ink` | `on-dark` | Paying: the money step of a task. One per screen, never beside a primary. |
| `tinted` | `tint-soft` | `tint-soft-text` | The second choice beside a primary. |
| `grey` | `fill` | `ink` | A quiet action inside a card. |
| `buy` | `buy-credits` | `on-buy-credits` | Only what buys a voucher: Discounts, Buy Credits, Buy. |
| `bid` | `bid-credits` | `on-bid-credits` | Only what places a bid: Bid Credits, Bid. |
| `plain` | none | `tint-text` | A way out: Not now, See all. |
| `destructive` | none | `danger` | A destructive yes, as plain words. |

- `small`: 30px tall, 15px bold, for the end of a row or a card (Reserve, Buy, Open).
- An icon sits before the word at 18px, stroke 2.25.
- Pressed dims to `opacity-pressed`; disabled is `opacity-disabled`; busy swaps the word for a ring and keeps the width.
- Full width on a phone; two buttons stack 8px apart, main first.
- The consumer provides: `label`, `onPress`, and optionally `kind`, `icon`, `small`, `busy`, `disabled`.
""", "components/button.tsx")

comp("TaskFoot", "Actions", 360, BTN + """
.foot{display:flex;flex-direction:column;gap:var(--space-sm);padding:var(--space-md) var(--space-lg) var(--space-lg);background:var(--bar);border-top:1px solid var(--separator)}
.foot .btn{width:100%}
.r{display:flex;gap:var(--space-sm)}
.back{width:var(--size-button);height:var(--size-button);flex:none;display:flex;align-items:center;justify-content:center;border-radius:var(--radius-full);border:0;background:var(--fill);cursor:pointer}
""", f"""<div class="wrap">
<div class="phone"><p class="cap">Pay and Tickets</p><div class="foot"><button class="btn dark">Pay MX$1,250</button><button class="btn tinted">Not now</button></div></div>
<div class="phone"><p class="cap">Reserve</p><div class="foot"><div class="r"><button class="back" aria-label="Back one step">{icon('chevron-left', 22, 2.25)}</button><button class="btn primary">Reserve</button></div></div></div>
</div>""", """
The foot of a task page: at most two capsules on a translucent bar under a hairline, main first.

- Paying is `dark`; every other task's main button is `primary`. The second is `tinted`.
- A bill is paid whole, by one guest. There is no split.
- Reserve and Move your table add a 50px round grey arrow that goes one step back.
- A closed task shows one grey line with the reason and no button.
- The foot pads the bottom safe area itself.
- The consumer provides the one or two labels and their handlers.
""", "components/task-foot.tsx")

comp("Chip", "Actions", 100, """
body{background:var(--paper)}
.chip{height:36px;display:inline-flex;align-items:center;gap:6px;padding:0 var(--space-lg);border-radius:var(--radius-full);border:0;background:var(--fill);font-size:15px;line-height:20px;font-weight:600;cursor:pointer}
.chip[aria-pressed=true]{background:var(--ink);color:var(--on-dark)}
.over{background:var(--paper);box-shadow:var(--shadow-card)}
""", f"""<div class="row" style="gap:8px">
<button class="chip" aria-pressed="true">Monterrey</button><button class="chip" aria-pressed="false">Guadalajara</button><button class="chip" aria-pressed="false">New York</button><button class="chip" aria-pressed="false">{icon('map-pin', 16, 2.25)}Near me</button><button class="chip over" aria-pressed="false">Over a map</button>
</div>
<script>
document.querySelectorAll('.chip').forEach(function (b) {{ b.addEventListener('click', function () {{ document.querySelectorAll('.chip').forEach(function (o) {{ o.setAttribute('aria-pressed', 'false'); }}); b.setAttribute('aria-pressed', 'true'); }}); }});
</script>""", """
A choice in a row of choices: a 36px capsule, grey at rest and dark when picked.

- 15px semibold. An icon may lead at 16px.
- Picked is `ink` under `on-dark`: dark, not pink, so a row of chips never competes with the main button.
- Over a map or a photo a resting chip is `paper` with `shadow-card`.
- A row of chips scrolls sideways; it never wraps to a second line on a phone.
- The consumer provides: the choices and the picked one.
""")

# ---- Forms
comp("Field", "Forms", 200, """
body{background:var(--paper)}
.field{display:flex;flex-direction:column;gap:6px;width:300px}
label{font-size:13px;line-height:18px;font-weight:600;color:var(--muted)}
.in{min-height:48px;padding:0 var(--space-lg);background:var(--paper);border:1px solid var(--border);border-radius:var(--radius-md);font-size:17px;display:flex;align-items:center;gap:2px;width:100%}
.in::placeholder,.in input::placeholder{color:var(--faint)}
input.in:focus,.in:focus-within{outline:2px solid var(--tint-text);outline-offset:-1px;border-color:var(--tint-text)}
.in input{flex:1;border:0;outline:0;background:none;min-height:46px;min-width:0}
.pre{color:var(--muted)}
.bad{border-color:var(--danger)}
.err{font-size:13px;line-height:18px;color:var(--danger);margin:0}
""", """<div class="row" style="align-items:flex-start">
<div class="field"><label for="a">Name</label><input id="a" class="in" value="Patricio"></div>
<div class="field"><label for="b">Instagram</label><div class="in"><span class="pre">@</span><input id="b" placeholder="yourhandle"></div></div>
<div class="field"><label for="c">Phone</label><input id="c" class="in bad" value="55 1234" aria-invalid="true" aria-describedby="ce"><p class="err" id="ce">Enter all ten digits.</p></div>
</div>""", """
A labelled text field: a 13px semibold muted label over a 48px white box with a hairline edge and a 12px corner.

- Text inside is 17px, so a phone never zooms the page on focus.
- Focus turns the edge `tint-text`, 2px.
- `prefix` puts a fixed muted mark before what is typed (Instagram's "@").
- An error turns the edge `danger` and adds one 13px `danger` line under the field.
- The label is always visible; a placeholder never replaces it.
- The consumer provides: `label`, the value and handlers, and optionally `error` and `prefix`.
""", "components/field.tsx")

comp("Switch", "Forms", 90, """
body{background:var(--paper)}
.sw{width:51px;height:31px;border-radius:16px;border:0;padding:0;position:relative;background:var(--switch-off);cursor:pointer}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:14px;background:var(--paper);box-shadow:var(--shadow-segment);transition:transform 150ms ease-out}
.sw[aria-checked=true]{background:var(--tint)}
.sw[aria-checked=true]::after{transform:translateX(20px)}
.sw[disabled]{opacity:var(--opacity-disabled);cursor:default}
@media (prefers-reduced-motion:reduce){.sw::after{transition:none}}
""", """<div class="row">
<button class="sw" role="switch" aria-checked="true" aria-label="Notifications"></button>
<button class="sw" role="switch" aria-checked="false" aria-label="Public profile"></button>
<button class="sw" role="switch" aria-checked="true" aria-label="Saving" disabled></button>
</div>
<script>
document.querySelectorAll('.sw:not([disabled])').forEach(function (b) { b.addEventListener('click', function () { b.setAttribute('aria-checked', b.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); }); });
</script>""", """
An on/off switch: a 51×31 capsule with a 27px white knob, `tint` when on.

- The knob slides in 150 ms; with Reduce Motion it jumps.
- `pending` holds it still at `opacity-disabled` while a save is in flight.
- It sits at the end of a list row whose label says what it turns on, and carries that label for a screen reader.
- The consumer provides: `on`, `onPress`, `label`, and optionally `pending`.
""", "components/switch.tsx")

comp("SegmentedControl", "Forms", 110, f"""
body{{background:var(--paper)}}
.seg{{display:flex;gap:4px;width:343px;max-width:100%}}
.seg button{{flex:1;height:40px;display:flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--border);background:var(--paper);border-radius:var(--radius-lg);font-size:15px;line-height:20px;font-weight:600;color:var(--muted);cursor:pointer}}
.seg button[aria-selected=true]{{background:var(--ink);border-color:var(--ink);color:var(--on-dark)}}
""", f"""<div class="seg" role="tablist" aria-label="Tickets">
<button role="tab" aria-selected="true">{icon('ticket', 14, 2.25)}Active</button><button role="tab" aria-selected="false">{icon('gift', 14, 2.25)}Gifts</button><button role="tab" aria-selected="false">{icon('history', 14, 2.25)}Past</button>
</div>
<script>
document.querySelectorAll('.seg button').forEach(function (b) {{ b.addEventListener('click', function () {{ document.querySelectorAll('.seg button').forEach(function (o) {{ o.setAttribute('aria-selected', 'false'); }}); b.setAttribute('aria-selected', 'true'); }}); }});
</script>""", """
A page's own tabs: a row of rounded boxes with a hairline edge, 40px tall, the lit one dark (Pato, 2026-12-21).

- For views of one page: Tickets' Active · Gifts · Past, Home's Places · Social.
- The lit box is `ink` with `on-dark` words; the rest are `paper` with a `border` edge. No pink: this is where you are, not an action.
- Tabs inside a card (a place's Credits card) keep the small form: a grey `fill` track, the lit segment `paper` with `shadow-segment`.
- An icon may lead each word at 14px.
- More than four choices is a row of Chips instead.
- The consumer provides: the tabs (`id`, `label`, optional `icon`), the lit one, and `onPick`.
""", "components/page-tabs.tsx")

keys = "".join(f'<button class="key">{k}</button>' for k in "123456789")
comp("AmountKeypad", "Forms", 340, """
body{background:var(--paper)}
.amt{text-align:center;font-size:56px;line-height:60px;font-weight:700;letter-spacing:-1.5px;font-variant-numeric:tabular-nums;margin:0 0 8px}
.kp{display:grid;grid-template-columns:repeat(3,1fr);padding:0 var(--space-lg)}
.key{height:56px;display:flex;align-items:center;justify-content:center;border:0;background:none;border-radius:var(--radius-md);font-size:28px;line-height:34px;font-weight:400;cursor:pointer}
.key:active{background:var(--fill)}
""", f"""<div class="phone"><p class="amt" id="amt" aria-live="polite">MX$1,250</p><div class="kp">{keys}<button class="key">.</button><button class="key">0</button><button class="key" aria-label="Delete">{icon('delete', 24, 2)}</button></div></div>
<script>
(function () {{
  var t = '1250', out = document.getElementById('amt');
  function show() {{ var p = (t || '0').split('.'); out.textContent = 'MX$' + Number(p[0]).toLocaleString('en-US') + (p.length > 1 ? '.' + p[1] : ''); }}
  document.querySelectorAll('.key').forEach(function (b) {{ b.addEventListener('click', function () {{
    var k = b.getAttribute('aria-label') ? 'back' : b.textContent, p = t.split('.');
    if (k === 'back') t = t.slice(0, -1);
    else if (k === '.') {{ if (t.indexOf('.') < 0) t = (t || '0') + '.'; }}
    else if (p.length > 1) {{ if (p[1].length < 2) t += k; }}
    else if (p[0] === '0') t = k;
    else if (p[0].length < 7) t += k;
    show();
  }}); }});
}})();
</script>""", """
Twelve keys for an amount, with no phone keyboard: 1 to 9, a dot, 0 and delete, each 56px tall.

- Digits are 28px regular on paper; a pressed key shows `fill`.
- The amount above it is `money-huge`, with its currency first.
- Cents stop at two digits; the whole stops at seven; a leading zero gives way.
- The consumer provides: `onKey`. The page shows the amount.
""", "components/amount-keypad.tsx")

# ---- Status
comp("StatusBox", "Status", 80, """
body{background:var(--paper)}
.s{display:inline-block;padding:3px 10px;border-radius:var(--radius-full);font-size:12px;line-height:16px;font-weight:600;white-space:nowrap}
.g{background:var(--status-green);color:var(--status-green-ink)}.gf{background:var(--gift-credits-wash);color:var(--gift-credits-ink)}.a{background:var(--status-amber);color:var(--status-amber-ink)}.b{background:var(--status-blue);color:var(--status-blue-ink)}.n{background:var(--status-grey);color:var(--status-grey-ink)}.r{background:var(--status-red);color:var(--status-red-ink)}
""", """<div class="row"><span class="s g">Confirmed</span><span class="s a">Pending</span><span class="s b">Calling</span><span class="s n">Cancelled</span><span class="s r">Declined</span></div>""", """
A ticket's one status: a capsule with a soft fill and dark words in the same hue, 12px semibold.

| Tone | Tokens | Means | Statuses |
| --- | --- | --- | --- |
| green | `status-green`, `status-green-ink` | It worked | Confirmed, Completed, Received |
| amber | `status-amber`, `status-amber-ink` | Waiting on someone | Pending, In progress, Processing, Sent |
| blue | `status-blue`, `status-blue-ink` | Under way | Calling; Paid, bonus pending |
| grey | `status-grey`, `status-grey-ink` | Over, nothing lost | Cancelled, Expired, Refunded |
| red | `status-red`, `status-red-ink` | Did not go through | Declined, Failed, Disputed |

- Status is the one place colour outside pink, white and dark is allowed, because it must be told apart at a glance. The word always shows.
- A status colour never fills a button. Status words stay English in every language.
- The consumer provides: `status` (`label`, `tone`).
""", "components/status-box.tsx")

def badge(ic, label, cls):
    return f'<span class="bd {cls}">{icon(ic, 12, 2.25)}{label}</span>'

comp("Badge", "Status", 80, """
body{background:var(--paper)}
.bd{height:20px;display:inline-flex;align-items:center;gap:4px;padding:0 8px;border-radius:var(--radius-full);font-size:12px;line-height:16px;font-weight:600}
.p{background:var(--buy-credits-wash);color:var(--buy-credits-ink)}.bl{background:var(--bid-credits-wash);color:var(--bid-credits-ink)}.gf{background:var(--gift-credits-wash);color:var(--gift-credits-ink)}.a{background:var(--status-amber);color:var(--status-amber-ink)}.n{background:var(--status-grey);color:var(--status-grey-ink)}.g{background:var(--status-green);color:var(--status-green-ink)}.d{background:var(--ink);color:var(--on-dark)}
""", f"""<div class="row" style="gap:6px">{badge('ticket', 'Big', 'p')}{badge('gavel', 'Bid', 'bl')}{badge('gift', 'Gift', 'gf')}{badge('coins', 'Credit', 'n')}{badge('receipt', 'Visit', 'n')}{badge('card', 'Card', 'd')}{badge('banknote', 'Cash', 'g')}</div>""", """
What a row is, in one word: a 20px capsule with a 12px icon and a 12px semibold word.

- Voucher: `buy-credits-wash` and `buy-credits-ink` (green). Bid: `bid-credits-wash` and `bid-credits-ink` (blue). Gift: `gift-credits-wash` and `gift-credits-ink` (purple). Credit and Visit: grey. Card: `ink`. Cash: green.
- How a visit was paid always reads card · cash · credit, in that order.
- A badge names a kind; a `StatusBox` names a state. A row may carry one of each.
- The consumer provides: the kind.
""", "components/badges.tsx")

comp("CountBubble", "Status", 80, """
body{background:var(--paper)}
.bub{height:22px;min-width:22px;padding:0 6px;border-radius:var(--radius-full);background:var(--tint);border:2px solid var(--paper);color:var(--on-tint);font-size:11px;line-height:13px;font-weight:700;font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;justify-content:center}
""", """<div class="row"><span class="bub" aria-label="3 unseen">3</span><span class="bub" aria-label="12 unseen">12</span><span class="bub" aria-label="More than 99 unseen">99+</span></div>""", """
A count of what is unseen: a 22px `tint` capsule with a 2px paper ring and an 11px bold number in dark.

- Sits on the top right of what it counts: Me in the tab bar, a cell on Me.
- Shows only above zero, and clears when the guest opens what it counts.
- The spoken label says the number and the noun ("3 unseen").
- The consumer provides: the count and its spoken label.
""", "components/count-bubble.tsx")

comp("TicketProgress", "Status", 100, """
body{background:var(--paper)}
.tp{display:flex;gap:var(--space-xs);padding:var(--space-xs) var(--space-lg) var(--space-md)}
.tp div{flex:1;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:16px;text-align:center;color:var(--muted)}
.tp i{height:6px;border-radius:3px;background:var(--fill-strong)}
.tp .done{color:var(--ink)}.tp .done i{background:var(--ink)}
.tp .now{color:var(--status-amber-ink);font-weight:600}.tp .now i{background:var(--status-amber-ink)}
""", """<div class="phone"><div class="tp" role="progressbar" aria-valuemin="1" aria-valuemax="4" aria-valuenow="2" aria-label="Pending"><div class="done"><i></i>Sent</div><div class="now"><i></i>Pending</div><div><i></i>Confirmed</div><div><i></i>Visit</div></div></div>""", """
The bar at the top of every ticket: one 6px segment and its word for each step of its life.

- `ink` where it has been, its status's ink colour where it stands, `fill-strong` for what is still to come.
- The step it stands on is semibold in the status's colour; a word a step, 12px, centred.
- It only says where the ticket is. Nothing on it is a button.
- A ticket that ended short of the road shows no steps after where it stopped.
- The consumer provides: `steps`, `at`, `tone`, `ended`.
""", "components/ticket-progress.tsx")

comp("Steps", "Status", 90, f"""
body{{background:var(--paper)}}
.steps{{display:flex;gap:var(--space-sm);width:343px;max-width:100%}}
.steps div{{flex:1;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:16px;color:var(--muted)}}
.steps i{{height:2px;border-radius:1px;background:var(--fill-strong)}}
.steps span{{display:flex;align-items:center;gap:4px}}
.steps .done i{{background:var(--faint)}}
.steps .now{{color:var(--ink);font-weight:600}}.steps .now i{{background:var(--ink)}}
""", f"""<div class="steps" aria-label="Step 2 of 3: Details"><div class="done"><i></i><span>{icon('check', 12, 2.5)}Time</span></div><div class="now"><i></i><span>Details</span></div><div><i></i><span>Preview</span></div></div>""", """
Named steps of a short flow: a 2px rule over each word, the current one dark and semibold, the done ones faded with a check.

- Three or four steps. More than that is a different flow.
- Use it where the step names help (Time · Details · Preview). A task header's wordless segments do the same job when they do not.
- The consumer provides: `labels` and `current`.
""", "components/steps.tsx")

comp("Spinner", "Status", 90, """
.sp{border-radius:50%;border-style:solid;border-color:var(--fill-strong);border-top-color:var(--ink);animation:turn 1s linear infinite}
.s1{width:16px;height:16px;border-width:2px}.s2{width:24px;height:24px;border-width:2px}.s3{width:32px;height:32px;border-width:3px}
.on{background:var(--ink);padding:12px;border-radius:var(--radius-md);display:flex}
.on .sp{border-color:rgba(255,255,255,.4);border-top-color:var(--on-dark)}
@keyframes turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.sp{animation:none}}
body{background:var(--paper)}
""", """<div class="row" style="gap:24px"><span class="sp s1" role="progressbar" aria-label="Loading"></span><span class="sp s2" role="progressbar" aria-label="Loading"></span><span class="sp s3" role="progressbar" aria-label="Loading"></span><span class="on"><span class="sp s2" role="progressbar" aria-label="Loading"></span></span></div>""", """
Something is being read: a ring with a grey track and a dark head, one turn a second.

- Three sizes: 16 (in a button), 24 (in a row or a card), 32 (a whole page, in its middle).
- On a dark fill the track is white at 40% and the head white.
- With Reduce Motion the ring stands still.
- A page that is still reading shows one spinner in its middle, or Skeletons, never both.
- The consumer provides: `size`, `onInk`, and optionally a spoken label.
""", "components/spinner.tsx")

comp("Skeleton", "Status", 170, """
.sk{background:var(--fill-strong);border-radius:var(--radius-md)}
.card{display:flex;gap:var(--space-md);padding:var(--space-md);background:var(--paper);border-radius:var(--radius-xl)}
.lines{flex:1;display:flex;flex-direction:column;gap:10px;padding-top:6px}
""", """<div class="phone"><div class="card" aria-hidden="true"><div class="sk" style="width:96px;height:96px;border-radius:var(--radius-lg)"></div><div class="lines"><div class="sk" style="height:18px;width:70%"></div><div class="sk" style="height:14px;width:50%"></div><div class="sk" style="height:30px;width:88px;border-radius:var(--radius-full);margin-top:auto"></div></div></div></div>""", """
A loading placeholder: a still `fill-strong` shape where content will land.

- Still, never pulsing or shimmering.
- It takes the size and corner of what replaces it, so nothing jumps when content arrives.
- Hidden from screen readers; the page says "Loading" once.
- The consumer provides: the shape's size.
""", "components/skeleton.tsx")

# ---- Rows and cards
chev = f'<span class="end">{icon("chevron-right", 16, 2.5)}</span>'
comp("SettingsGroup", "Rows", 300, f"""
.gh{{font-size:13px;line-height:18px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.02em;margin:0 var(--space-lg) var(--space-sm)}}
.group{{background:var(--paper);border-radius:var(--radius-lg);overflow:hidden}}
.srow{{display:flex;align-items:center;gap:var(--space-md);min-height:var(--size-row);padding:0 var(--space-lg);background:none;border:0;text-align:left;width:100%;cursor:pointer;position:relative}}
.srow:active{{background:var(--fill)}}
.srow+.srow::before{{content:"";position:absolute;top:0;left:58px;right:0;height:1px;background:var(--separator)}}
.sq{{width:30px;height:30px;border-radius:var(--radius-sm);background:var(--tint-soft);color:var(--tint-soft-text);display:flex;align-items:center;justify-content:center;flex:none}}
.sq.dk{{background:var(--ink);color:var(--on-dark)}}
.copy{{flex:1;min-width:0;padding:11px 0}}
.copy small{{display:block;font-size:13px;line-height:18px;color:var(--muted)}}
.val{{color:var(--muted)}}
.end{{color:var(--faint);display:flex}}
.gf{{font-size:13px;line-height:18px;color:var(--muted);margin:var(--space-sm) var(--space-lg) 0}}
""", f"""<div class="phone"><p class="gh">Account</p><div class="group">
<button class="srow"><span class="sq">{icon('bell', 18, 2.25)}</span><span class="copy">Notifications<small>Reservations and payments</small></span>{chev}</button>
<button class="srow"><span class="sq">{icon('calendar', 18, 2.25)}</span><span class="copy">Calendar</span><span class="val">Google</span>{chev}</button>
<button class="srow"><span class="sq dk">{icon('file-text', 18, 2.25)}</span><span class="copy">Terms</span><span class="end">{icon('arrow-up-right', 16, 2.5)}</span></button>
</div><p class="gf">Mesita only writes reservations to your calendar.</p></div>""", """
Rows in one card: a white inset group with a 16px corner on the grey page, an uppercase 13px header over it and an optional footnote under it.

- A row is 44px or taller: a 30px rounded square with an 18px icon, a 17px label, an optional 13px muted line under it, an optional muted value, then what a tap does.
- The icon square is `tint-soft` with `tint-soft-text`; a row about Mesita itself or money may use `ink`.
- Hairlines sit between rows and start at the label, not the icon.
- A row that opens something here ends in a chevron; one that leaves the app ends in `arrow-up-right`, never a chevron.
- No border and no shadow on the grey page: the white is the card. On a white page, wrap it in a hairline.
- The consumer provides: the group's `title` and footnote, and per row `icon`, `label`, and optionally `sub`, `value`, `external`, `onPress`.
""", "components/settings-row.tsx")

comp("SectionCard", "Rows", 220, BTN + f"""
.card{{background:var(--paper);border-radius:var(--radius-xl);padding:var(--space-xl);display:flex;flex-direction:column;gap:var(--space-lg)}}
.head{{display:flex;align-items:center;gap:var(--space-md)}}
.chipi{{width:40px;height:40px;border-radius:var(--radius-md);background:var(--tint-soft);color:var(--tint-soft-text);display:flex;align-items:center;justify-content:center;flex:none}}
.words{{flex:1;min-width:0}}
.words b{{display:block;font-size:17px;line-height:22px;font-weight:600}}
.words span{{display:block;font-size:13px;line-height:18px;color:var(--muted)}}
.card p{{margin:0;font-size:15px;line-height:20px}}
""", f"""<div class="phone"><div class="card"><div class="head"><span class="chipi">{icon('wallet', 20, 2.25)}</span><div class="words"><b>Partner account</b><span>Take payments and sell credits</span></div><button class="btn tinted small">Set up</button></div><p>Accept the terms and connect Stripe. It takes about five minutes.</p></div></div>""", """
A titled box: a 22px-corner white card with a 40px icon chip, a 17px semibold title, a one-line 13px subtitle, a right slot, then its body.

- 20px padding, 16px between head and body.
- The right slot holds one small button or one switch, never both.
- The subtitle is one line that says what the box is for; the body explains or lists.
- On the grey page it has no border; on white it wears a hairline.
- The consumer provides: `icon`, `title`, `subtitle`, the right slot and the body.
""", "components/section-card.tsx")

comp("StatGrid", "Rows", 260, """
.sg{display:grid;grid-template-columns:1fr 1fr;background:var(--paper);border-radius:var(--radius-lg);overflow:hidden}
.cell{padding:var(--space-lg);display:flex;flex-direction:column;gap:4px;border-right:1px solid var(--separator);border-bottom:1px solid var(--separator);margin:0 -1px -1px 0}
.wide{grid-column:1/-1}
.cell span{font-size:13px;line-height:18px;color:var(--muted)}
.cell b{font-size:28px;line-height:34px;font-weight:700;letter-spacing:-.3px;font-variant-numeric:tabular-nums}
.pos{color:var(--positive)}.neg{color:var(--danger)}
""", """<div class="phone"><div class="sg">
<div class="cell" aria-label="Views: 12,480"><span>Views</span><b>12,480</b><span>Times your card was on screen</span></div>
<div class="cell" aria-label="Clicks: 1,932"><span>Clicks</span><b>1,932</b><span>Times your profile was opened</span></div>
<div class="cell" aria-label="Received: MX$48,200"><span>Received</span><b class="pos">MX$48,200</b></div>
<div class="cell" aria-label="You owe: MX$2,410"><span>You owe</span><b class="neg">MX$2,410</b></div>
</div></div>""", """
A page's numbers: a label over a large value, two by two in one white card split by hairlines.

- Label and note are 13px muted; the value is `money-title` with tabular figures.
- Every number gets one line under it that says what it means.
- Green (`positive`) is money received; red (`danger`) is money owed. Everything else is `ink`.
- Four numbers at most. A `wide` one takes the whole row.
- The consumer provides: `stats` (`label`, `value`, optional `note`, `ink`, `wide`).
""", "components/stat-grid.tsx")

rows = [("Ana G.", "A7K2", "MX$1,200", "MX$240", "Confirmed", "g"), ("Luis M.", "B3X9", "MX$640", "MX$64", "Pending", "a"), ("Sofía R.", "C1P4", "MX$2,000", "MX$400", "Confirmed", "g")]
trs = "".join(f'<tr{" class=fresh" if i == 0 else ""}><th scope="row">{n}</th><td class="mono">{i_}</td><td class="num">{a}</td><td class="num">{b}</td><td><span class="s {t}">{s}</span></td></tr>' for i, (n, i_, a, b, s, t) in enumerate(rows))
comp("DataTable", "Rows", 250, """
.tw{background:var(--paper);border-radius:var(--radius-lg);overflow-x:auto;max-width:560px}
table{border-collapse:collapse;width:100%;font-size:15px;line-height:20px}
th,td{padding:0 var(--space-md);height:44px;text-align:left;white-space:nowrap;font-weight:400}
thead th{height:36px;font-size:13px;line-height:18px;font-weight:600;color:var(--muted)}
tbody tr{border-top:1px solid var(--separator)}
th:first-child{position:sticky;left:0;background:var(--paper);padding-left:var(--space-lg);border-right:1px solid var(--separator);font-weight:600}
thead th:first-child{font-weight:600}
.num{text-align:right;font-variant-numeric:tabular-nums}
.mono{font-family:ui-monospace,Menlo,monospace;font-size:13px;color:var(--muted)}
.fresh td,.fresh th:first-child{background:var(--tint-soft)}
.s{display:inline-block;padding:3px 10px;border-radius:var(--radius-full);font-size:12px;line-height:16px;font-weight:600}
.g{background:var(--status-green);color:var(--status-green-ink)}.gf{background:var(--gift-credits-wash);color:var(--gift-credits-ink)}.a{background:var(--status-amber);color:var(--status-amber-ink)}
""", f"""<div class="tw" tabindex="0" role="region" aria-label="Vouchers sold"><table><thead><tr><th scope="col">Guest</th><th scope="col">Id</th><th scope="col" class="num">Paid</th><th scope="col" class="num">Bonus</th><th scope="col">Status</th></tr></thead><tbody>{trs}</tbody></table></div>""", """
Rows of numbers: a white table that scrolls sideways under a sticky first column, with hairlines between 44px rows.

- Headers are 13px semibold muted; cells are 15px.
- Money and counts are right-aligned with tabular figures. A short id is mono, 13px, muted.
- A row a live re-read just added is tinted `tint-soft`.
- A table, not cards, whenever rows share the same numbers.
- The consumer provides: `columns` (`label`, `width`, `numeric`, `mono`, `cell`), `rows`, `rowKey`, and optionally `fresh` and `onRowPress`.
""", "components/data-table.tsx")

# ---- Chrome
comp("NavBar", "Chrome", 220, f"""
.nb{{background:var(--bar);border-bottom:1px solid var(--separator)}}
.bar{{height:44px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 var(--space-sm)}}
.back{{display:inline-flex;align-items:center;gap:2px;border:0;background:none;color:var(--tint-text);font-size:17px;cursor:pointer;min-height:44px;padding:0 var(--space-sm) 0 0}}
.bar b{{font-size:17px;line-height:22px;font-weight:600;white-space:nowrap}}
.rt{{justify-self:end;border:0;background:none;color:var(--tint-text);min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer}}
.large{{padding:var(--space-xs) var(--space-lg) var(--space-sm)}}
.large p{{margin:0;font-size:13px;line-height:18px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.02em}}
.large h1{{margin:0;font-size:34px;line-height:41px;font-weight:700;letter-spacing:-.4px}}
.lrow{{display:flex;align-items:flex-end;justify-content:space-between}}
.av{{width:36px;height:36px;border-radius:18px;background:var(--ink);color:var(--on-dark);display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600}}
""", f"""<div class="wrap">
<div class="phone"><p class="cap">A pushed page</p><div class="nb"><div class="bar"><button class="back">{icon('chevron-left', 24, 2.5)}Me</button><b>Notifications</b><button class="rt" aria-label="Search">{icon('search', 22, 2.25)}</button></div></div></div>
<div class="phone"><p class="cap">A top-level page</p><div class="nb" style="border:0;background:var(--page)"><div class="large"><div class="lrow"><div><p>Friday 19 December</p><h1>Discover</h1></div><span class="av" aria-label="Your profile">P</span></div></div></div></div>
</div>""", """
A page's top bar, in two forms: a 44px bar with Back and a centred 17px semibold title, or a large 34px bold title on a top-level page.

- **Pushed page:** Back is a pink chevron and the name of where it returns, in `tint-text`. The title is centred, one line. One action at most on the right, as a pink icon or word.
- **Top-level page** (Home, Search, Pay, Me): an uppercase 13px muted eyebrow over a `large-title`, left; the guest's photo or initial on the right. As the page scrolls, the large title gives way to the 44px bar.
- The bar is translucent `bar` with a hairline foot once content scrolls under it.
- A screen only names its title.
- The consumer provides: `title`, and optionally the eyebrow, where Back returns, and the right action.
""", "components/header.tsx")

comp("TaskHeader", "Chrome", 120, """
.band{background:var(--paper);border-bottom:1px solid var(--separator)}
.tr{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;min-height:52px;padding:0 var(--space-lg)}
.leave{background:none;border:0;padding:0;min-height:44px;color:var(--tint-text);font-size:17px;cursor:pointer;justify-self:start}
.clock{justify-self:end;font-size:15px;line-height:20px;font-weight:600;font-variant-numeric:tabular-nums}
.names{text-align:center}
.names b{display:block;font-size:17px;line-height:22px;font-weight:600}
.names span{display:block;font-size:13px;line-height:18px;color:var(--muted)}
.steps{display:flex;gap:var(--space-xs);padding:6px var(--space-lg) var(--space-md)}
.steps i{flex:1;height:4px;border-radius:2px;background:var(--fill-strong)}
.steps i.done{background:var(--ink)}
""", """<div class="phone"><div class="band"><div class="tr"><button class="leave">Cancel</button><div class="names"><b>Reserve</b><span>Taquería Orinoco</span></div><div class="clock">4:32</div></div><div class="steps" role="progressbar" aria-valuemin="1" aria-valuemax="3" aria-valuenow="2" aria-label="Step 2 of 3"><i class="done"></i><i class="done"></i><i></i></div></div></div>""", """
The one header of Pay, Tickets and Reserve: the word that leaves on the left, the title with the place under it, the clock on the right.

- Left: "Cancel" or "Close" in `tint-text`, 17px.
- Centre: the title 17px semibold, the place 13px muted under it.
- Right: the clock, 15px semibold tabular, or nothing. It turns `danger` in its last minute.
- Under it, where the guest goes step by step: one 4px segment a step, `ink` up to where they are, no words.
- A hairline closes the band. Its page ends in `TaskFoot`.
- The consumer provides: `title`, and optionally the place, the leaving word, the clock and the step count.
""", "components/task-header.tsx")

def tab(name, label, on=False, bubble=""):
    cur = ' aria-current="page"' if on else ""
    b = f'<span class="bub" aria-label="{bubble} unseen">{bubble}</span>' if bubble else ""
    return f'<a class="tab{" on" if on else ""}" href="#"{cur}><span class="ic">{icon(name, 24, 2)}{b}</span>{label}</a>'

comp("TabBar", "Chrome", 110, """
.tb{background:var(--bar);border-top:1px solid var(--separator);padding:6px 0 2px;display:flex}
.tab{flex:1;min-height:49px;display:flex;flex-direction:column;align-items:center;gap:2px;text-decoration:none;color:var(--faint);font-size:11px;line-height:13px;font-weight:600}
.tab span.ic{position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:28px;border-radius:var(--radius-full)}
.tab{color:var(--muted)}.tab .ic{color:var(--faint)}
.on{color:var(--tint-text)}.on .ic{background:var(--tint);color:var(--paper)}.on .ic svg{width:20px;height:20px}
.bub{position:absolute;top:-6px;right:-12px;height:20px;min-width:20px;padding:0 5px;border-radius:var(--radius-full);background:var(--tint);border:2px solid var(--paper);color:var(--on-tint);font-size:11px;line-height:13px;font-weight:700;display:flex;align-items:center;justify-content:center}
""", f"""<div class="phone"><nav class="tb" aria-label="Main">{tab('mark', 'Home', True)}{tab('search', 'Search')}{tab('qr', 'Pay')}{tab('user', 'Me', False, '3')}</nav></div>""", """
The bottom bar: Home · Search · Pay · Me, each a 24px icon over an 11px semibold label, on a translucent bar with a hairline on top.

- The lit item wears a `tint` capsule (44 by 28) with a white 20px icon, over a `tint-text` word (Pato, 2026-12-21). The rest are grey: `faint` icons, `muted` words.
- Home's icon is Mesita's mark. Me wears the guest's photo when there is one, and the count.
- It pads the bottom safe area. A task's code and receipt hide it.
- Labels do not grow with Dynamic Type.
- The consumer provides: the items, the focused route, the guest's photo and the unseen count.
""", "components/tab-bar.tsx")

comp("WebNav", "Chrome", 110, BTN + """
body{padding:0}
.wn{background:var(--ink);height:60px;display:flex;align-items:center;gap:var(--space-xs);padding:0 var(--space-2xl)}
.wn img{height:22px;margin-right:var(--space-lg)}
.wn a{height:40px;display:flex;align-items:center;padding:0 var(--space-lg);border-radius:var(--radius-full);color:var(--on-dark-muted);text-decoration:none;font-size:15px;line-height:20px;font-weight:600}
.wn a[aria-current]{background:var(--pink-950);color:var(--pink-200)}
.wn .sp{flex:1}
.wn .lang{color:var(--on-dark-muted);font-size:13px;font-weight:600;margin-right:var(--space-md)}
.wn .btn{min-height:40px;font-size:15px}
.wn :focus-visible{outline-color:var(--pink-200)}
""", """<nav class="wn" aria-label="Main"><a href="#" aria-current="page">Discover</a><a href="#">Add</a><a href="#">For Consumers</a><a href="#">For Businesses</a><span class="sp"></span><span class="lang">EN / ES</span><button class="btn primary">Contact</button></nav>""", """
The web's top bar: a 60px dark band with capsule links and one pink button on the right.

- The band is `ink`. Links are 15px semibold in `on-dark-muted`; the current one is a `pink-950` capsule with `pink-200` words.
- One `primary` button at most, on the right, 40px tall.
- On a phone-width page it gives way to the `NavBar` and `TabBar`.
- With Mesita Business's `PageHeader` it is the only dark chrome in the system. Pages under it are white and grey.
- The consumer provides: the links, the current one, and the button.
""")

comp("PageHeader", "Chrome", 250, BTN + """
body{padding:0}
.ph{background:var(--ink);color:var(--on-dark);padding:var(--space-2xl) var(--space-3xl);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space-xl) var(--space-2xl)}
.ph h1{margin:0;font-size:28px;line-height:34px;font-weight:700}
.ph p{flex-basis:100%;margin:calc(var(--space-md) - var(--space-xl)) 0 0;min-height:20px;font-size:15px;line-height:20px;color:var(--on-dark-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph .ctl{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-sm)}
.ph .ctl button{height:44px;display:inline-flex;align-items:center;gap:var(--space-sm);padding:0 var(--space-lg);border:0;border-radius:var(--radius-md);background:rgba(255,255,255,.12);color:var(--on-dark);font:inherit;font-size:15px;line-height:20px;font-weight:600;cursor:pointer}
.bar{flex-basis:100%;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr);gap:var(--space-xs);padding:var(--space-xs);border-radius:var(--radius-lg);background:rgba(255,255,255,.12);overflow-x:auto;scrollbar-width:none}
.bar a{height:44px;display:flex;align-items:center;justify-content:center;gap:var(--space-sm);padding:0 var(--space-lg);border-radius:var(--radius-md);color:var(--on-dark);text-decoration:none;white-space:nowrap;font-size:15px;line-height:20px;font-weight:600}
.bar a[aria-current]{background:var(--paper);color:var(--ink);box-shadow:var(--shadow-segment)}
.ph :focus-visible{outline-color:var(--on-dark)}
""", f"""<header class="ph"><div><h1>Activity</h1></div><div class="ctl"><button>{icon('calendar', 18, 2)} Last 30 days {icon('chevron-down', 16, 2.5)}</button><button>{icon('download', 18, 2)} Export</button></div><nav class="bar" aria-label="Activity"><a href="#" aria-current="page">Customers</a><a href="#">Views</a><a href="#">Reservations</a><a href="#">Rewards</a><a href="#">Vouchers</a><a href="#">Bills</a><a href="#">Gifts</a><a href="#">Payouts</a></nav><p>Guests who liked, visited or bought here.</p></header>""", """
Every Mesita Business page's header, web and phone: a dark band with the page's name, its controls, its sub-pages in one bar inside it, and one line.

- The band is `ink` on the web (the wine on the phone). The name is 28px bold; the line 15px in `on-dark-muted`.
- Controls sit on the right, shaped like the bar under them: 44px tall, `radius-md`, white at 12% with `on-dark` words, an 18px icon before the word. Never a capsule, never pink. A control that changes what the page shows (Activity's period) wears a calendar and ends in a chevron. On a phone they share one full-width row under the name.
- Sub-pages are one bar under the name: a `radius-lg` track of white at 12%, 4px inside, each sub-page a link 44px tall, 15px semibold, white. The open one is a `paper` chip, `radius-md`, `ink` words, `shadow-segment`, marked `aria-current`.
- The sub-pages share the bar in equal parts. Five or more run the band's full width, so the bar and the controls end on one line; fewer are at most 176px wide each. When they do not fit the bar scrolls sideways with the open one in view and the hidden edge fading: never a second row, never smaller words.
- A sub-page that is locked wears a 14px padlock after its word.
- The line is last, 12px under the bar, and is the open sub-page's own: one sentence on what that sub-page shows, changing with the selection. It is always one row, cut with an ellipsis when it does not fit, so the band is as tall on every sub-page.
- A page with no sub-pages has the same band without the bar, its line 4px under the name. No underline tabs and no grey segmented row under the band.
- The consumer provides: the name, the controls, and the sub-pages with the open one and each one's line; or, with no sub-pages, the page's line.
""")

# ---- Places and money
def reward_circles(total, filled):
    w, h = 375, 144
    d = min(w * 0.78 / (total + (total - 1) * 0.42), h * 0.235)
    gap, r = d * 0.42, d / 2
    x = (w - (total * d + (total - 1) * gap)) / 2 + r
    cy = h - h * 0.16 - r
    return "".join(
        f'<circle cx="{x + i * (d + gap):.2f}" cy="{cy:.2f}" r="{r:.2f}" class="{"f" if i < filled else "e"}"/>'
        for i in range(total))

comp("RewardCard", "Places", 330, """
.rc{width:327px;max-width:100%;background:var(--paper);border:1px solid var(--separator);border-radius:var(--radius-xl);box-shadow:var(--shadow-card);padding:var(--space-lg);display:flex;flex-direction:column;gap:var(--space-md)}
.rc h3{margin:0;font-size:20px;line-height:25px;font-weight:600}
.rc svg{display:block;width:100%;border-radius:var(--radius-md);background:var(--ink)}
.rc .f{fill:var(--paper)}
.rc .e{fill:var(--dim);stroke:var(--paper);stroke-width:1.9}
.rc p{margin:0;font-size:15px;line-height:20px;color:var(--muted)}
.rc p b{display:block;font-size:17px;line-height:22px;font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
""", f"""<article class="rc" aria-label="Taquería Orinoco, 3 of 7 visits"><h3>Taquería Orinoco</h3><svg viewBox="0 0 375 144" aria-hidden="true">{reward_circles(7, 3)}</svg><p><b>3 of 7 visits</b>Free dessert</p></article>""", """
A guest's visits card at one place, as the owner sees it before turning Rewards on: the name, the picture with one circle a visit, how many are left, and the reward.

- The picture is the server's own drawing (`_shared/rewards/card-picture.ts`), at 375 by 144: the place's photo, darker toward its foot, with one centred row of circles there. Visits made are white; the rest are dark with a white edge.
- With no photo the picture is `ink`.
- No words sit on the picture. The name goes over it; "3 of 7 visits" and the reward go under it.
- The reward line is optional. With none, the line is not there.
- "Powered by Mesita" is on the guest's page under the QR, never on this preview.
- The consumer provides: the place's name and photo, the visits made, the visits that fill the card, and optionally the reward.
""")

comp("PlaceCard", "Places", 270, BTN + f"""
.pc{{display:flex;flex-direction:column;background:var(--paper);border:1px solid var(--separator);border-radius:var(--radius-xl);overflow:hidden;width:374px;max-width:100%}}
.pt{{display:flex;flex-direction:column;gap:10px;padding:var(--space-md)}}
.hd{{display:flex;align-items:center;gap:var(--space-sm)}}
.fc{{display:flex;flex:none}}
.fc span{{box-sizing:border-box;width:40px;height:40px;margin-left:-12px;border:2px solid var(--paper);border-radius:var(--radius-full);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:var(--ink)}}
.fc span:first-child{{margin-left:0}}
.wh{{flex:1;min-width:0;white-space:nowrap}}
.wh b{{display:block;font-size:20px;line-height:25px;font-weight:700;color:var(--ink)}}
.wh span{{font-size:13px;line-height:18px;color:var(--muted)}}
.rd{{flex:none;box-sizing:border-box;width:36px;height:36px;min-height:36px;padding:0;border:0;border-radius:var(--radius-full);display:flex;align-items:center;justify-content:center}}
.pr{{display:flex;gap:var(--space-md)}}
.ph{{flex:none;width:104px;min-height:96px;border-radius:var(--radius-md);background:var(--ink);color:var(--paper);display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:700}}
.info{{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:var(--space-xs)}}
.info h3{{margin:0;font-size:20px;line-height:25px;font-weight:600}}
.info p{{margin:0;font-size:15px;line-height:20px;color:var(--muted)}}
.info p b{{color:var(--positive);font-weight:600}}
.tgs{{display:flex;gap:var(--space-xs)}}
.tg{{height:20px;padding:0 8px;border-radius:var(--radius-full);font-size:12px;font-weight:600;display:flex;align-items:center;gap:4px;white-space:nowrap}}
.tg.prem{{background:var(--tint);color:var(--on-tint)}}
.tg.part{{background:var(--buy-credits);color:var(--on-buy-credits)}}
.ps{{color:var(--ink);font-weight:600}}
.ps i{{font-style:normal;opacity:.3}}
.stub{{position:relative;border-top:2px dashed var(--separator);padding:var(--space-md);display:flex;gap:var(--space-sm)}}
.stub:before,.stub:after{{content:"";position:absolute;top:-10px;width:18px;height:18px;border-radius:var(--radius-full);background:var(--page)}}
.stub:before{{left:-10px}}
.stub:after{{right:-10px}}
.stub .btn{{flex:1;min-width:0;min-height:40px;border-radius:var(--radius-full);padding:0 var(--space-xs);font-size:15px;font-weight:700;gap:6px;white-space:nowrap}}
""", f"""<article class="pc"><div class="pt"><div class="hd"><div class="fc" aria-hidden="true"><span style="background:var(--place-card-pink)">AG</span><span style="background:var(--place-card-green)">LM</span><span style="background:var(--place-card-blue)">MP</span></div><div class="wh"><b>Ana</b><span>and 12 others like this</span></div><button class="btn grey rd" aria-label="Like">{icon('heart', 16, 2)}</button><button class="btn grey rd" aria-label="Share">{icon('share-2', 16, 2)}</button></div><div class="pr"><div class="ph" role="img" aria-label="Photo of Taquería El Faro">T</div><div class="info"><div class="tgs"><span class="tg prem">★ Premier</span><span class="tg part">Partner</span></div><h3>Taquería El Faro</h3><p><span class="ps">$<i>$$$</i></span> · Taco restaurant</p><p><b>Open</b> until 23:00</p></div></div></div><div class="stub"><button class="btn dark">{icon('calendar-check', 14, 2)}Reserve</button><button class="btn buy">Prepay +20%</button></div></article>""", """
One place as a ticket: who likes it, the place, a dashed line, then its two actions, in a white card with a hairline and a 22px corner. It lies on grey.

- Who likes it comes first: up to three 40px faces, the newest liker's first name in `title-3` bold and "and 12 others like this" under it in `footnote`, muted. A face with no photo is its initials on a soft ground. With no likes there is no head, and Like and Share stand beside the name.
- Like and Share are grey 36px circles at the right of the head. A liked place's Like is `ink`.
- The photo is on the left, 104px wide, with a 12px corner. With no photo, the place's initial on `ink`. Nothing sits on it.
- The tags stand over the name: Premier, a pink pill with a star and dark words; Partner, a green pill with a card icon, for a place that sells a voucher with a bonus.
- The name is `title-3`, one or two lines. Facts are `subhead`: the price tier and the kind, then **Open** in `positive` with its hour. The tier is four dollar signs, the place's own in `ink` and the rest faint; never a money range, never a follower count, never Google's stars.
- The ticket line is dashed, with a notch at each side in the colour the card lies on.
- Under it, two 40px capsules on one line: Reserve, `dark`, always left; "Prepay +20%", `buy-credits` green, always right, with the highest voucher bonus on sale. One alone takes the row. Neither, no ticket line. A card never mentions Pay Bill or a bid.
- On a map the card is the same, smaller: 34px faces, an 84px photo, the name on one line with its tags beside it, 36px buttons, a shadow and no hairline.
- The whole card opens the place; each button catches its own tap.
- The consumer provides: the place (name, photo, facts, what it offers, who likes it), `saved`, and the handlers.
""", "features/discovery/components/place-card.tsx")

def vc(size, pay, now, later, pct, cls="", extra=""):
    return f'<button class="vc {cls}" role="radio" aria-checked="{"true" if "on" in cls else "false"}"{" disabled" if "out" in cls else ""}><span class="vb"><span class="sz">{size}</span><span>Pay <b>{pay}</b></span><b>{now}</b><b>{later}</b>{extra}</span><span class="sqr">{pct}</span></button>'

comp("VoucherCard", "Money", 640, """
body{background:var(--paper)}
.list{display:flex;flex-direction:column;gap:var(--space-md)}
.vc{display:flex;align-items:center;gap:var(--space-lg);padding:var(--space-lg);border-radius:var(--radius-lg);border:2px solid var(--buy-credits);background:var(--buy-credits);color:var(--on-buy-credits);text-align:left;width:100%;cursor:pointer}
.vc.on{border-color:var(--ink)}
.vb{flex:1;min-width:0;display:flex;flex-direction:column;font-size:17px;line-height:22px;font-variant-numeric:tabular-nums}
.vb b{font-weight:600}
.sz{font-size:13px;line-height:18px;font-weight:600;text-transform:uppercase;letter-spacing:.02em;font-weight:700;margin-bottom:var(--space-xs)}
.sqr{width:88px;height:88px;border-radius:var(--radius-md);background:var(--ink);color:var(--on-dark);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;flex:none;font-size:13px;line-height:18px;font-weight:600}
.sqr b{font-size:28px;line-height:34px;font-weight:700;font-variant-numeric:tabular-nums}
.out{background:var(--buy-credits-wash);border-color:var(--buy-credits-wash);cursor:default}
.out .sqr{background:var(--muted)}
.sp{background:var(--special-credits);border-color:var(--special-credits);color:var(--on-special-credits)}
.sp.on{border-color:var(--ink)}
.left{font-size:13px;line-height:18px;font-weight:600;margin-top:var(--space-xs)}
""", f"""<div class="phone"><div class="list" role="radiogroup" aria-label="Vouchers">{vc('Small', 'MX$200', 'Get MX$200 right now', 'Get MX$10 in 3 hours', '<b>5%</b>Bonus', 'on')}{vc('Big', 'MX$2,000', 'Get MX$2,000 right now', 'Get MX$200 in 3 hours', '<b>10%</b>Bonus')}</div><p class="cap" style="margin-top:16px">Special</p><div class="list">{vc('Special Small', 'MX$200', 'Get MX$200 right now', 'Get MX$66.66 in 3 hours', '<b>33%</b>Bonus', 'sp', '<span class="left">75 left</span>')}</div><p class="cap" style="margin-top:16px">Sold out</p><div class="list">{vc('Big', 'MX$2,000', 'Get MX$2,000 right now', 'Get MX$200 in 3 hours', 'Sold out', 'out')}</div></div>""", """
One voucher on sale: its size in capitals, what you pay and what you get, and the bonus percent in a dark square.

- A Standard voucher's card is green: `buy-credits` with dark `on-buy-credits` words and a 16px corner. Picked, it wears a 2px `ink` ring.
- A Special voucher's card is gold: `special-credits` with dark `on-special-credits` words, the same shape, and one more line under the amounts, "N left", the whole vouchers the place can still sell. It is drawn only where the place sells one.
- Three lines, 17px: "Pay **X**", "Get Y right now", "Get Z in 3 hours". Amounts are semibold with tabular figures.
- The square is `ink` with the percent in 28px bold and the word Bonus.
- Sold out or shut: the green fades to `buy-credits-wash`, the square turns grey and it says why. The words are never dimmed.
- Cards stack 12px apart; one is picked when the page opens.
- Three kinds of voucher exist: Standard (Small, Medium and Big, green), Special (Special Small and Special Big, gold) and a won Bid (blue, drawn by its own parts). There is no Welcome voucher (Pato, 2026-12-19).
- The consumer provides: the voucher's size, amounts, percent, and whether it can be bought.
""", "features/place/screens/offers-screen.tsx")

def tile(ic, title, line, cls=""):
    return f'<button class="tile {cls}"><span class="mk">{ic}</span><b>{title}</b><span>{line}</span></button>'

comp("PayTile", "Money", 330, f"""
body{{background:var(--paper)}}
.grid{{display:flex;flex-direction:column;gap:var(--space-sm)}}
.three{{display:flex;gap:var(--space-sm)}}
.tile{{flex:1;min-width:0;border:0;border-radius:var(--radius-xl);padding:var(--space-lg) 6px;display:flex;flex-direction:column;align-items:center;gap:var(--space-xs);background:var(--tint-soft);cursor:pointer;text-align:center}}
.tile:active{{opacity:var(--opacity-pressed)}}
.tile b{{font-size:17px;line-height:22px;font-weight:600}}
.tile span{{font-size:13px;line-height:18px;color:var(--muted)}}
.mk{{width:48px;height:48px;border-radius:24px;background:var(--tint);color:var(--on-tint)!important;display:flex;align-items:center;justify-content:center;margin-bottom:var(--space-sm);font-size:22px!important;font-weight:700}}
.buyt,.bidt,.giftt{{background:var(--ink);color:var(--on-dark)}}.buyt .mk,.bidt .mk,.giftt .mk{{background:var(--paper);color:var(--ink)!important}}.buyt span,.bidt span,.giftt span{{color:var(--on-dark-muted)}}
.bill{{background:var(--tint);color:var(--on-tint)}}.bill .mk{{background:var(--ink);color:var(--tint)!important}}
.bill span{{color:var(--on-tint)}}
""", f"""<div class="phone"><div class="grid">{tile(icon('qr', 24, 2.25), 'Pay Bill', 'Show your code to the waiter', 'bill')}<div class="three">{tile('%', 'Buy Credits', 'Pay ahead, get a bonus', 'buyt')}{tile(icon('gavel', 24, 2.25), 'Bid Credits', 'Name an amount', 'bidt')}{tile(icon('gift', 24, 2.25), 'Gift Credits', 'Send to a friend', 'giftt')}</div></div></div>""", """
A money action on Pay: a 48px round mark over a 17px semibold name and one 13px line, in a tile with a 22px corner.

- Pay Bill is the pink tile: `tint` with dark words and a dark mark holding a pink code, as wide as the three under it (Pato, 2026-12-21).
- Buy, Bid and Gift Credits are dark tiles side by side: `ink` with white words and a white mark holding a dark icon. Pay wears no green, blue or purple.
- One line under the name says what it does, two lines at most.
- Each action also keeps its own mark (the code, the percent, the gavel, the gift), so colour never works alone.
- The consumer provides: the mark, the name, the line and `onPress`.
""", "features/pay/screens/pay-screen.tsx")

comp("CardFace", "Money", 250, """
body{background:var(--paper)}
.cf{width:320px;aspect-ratio:1.586;border-radius:var(--radius-xl);padding:var(--space-xl);display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden}
.credit{background:var(--tint);color:var(--on-tint)}
.gift{background:var(--ink);color:var(--on-dark)}
.top{display:flex;align-items:center;gap:var(--space-sm);font-size:17px;line-height:22px;font-weight:600;position:relative}
.top i{width:32px;height:32px;border-radius:var(--radius-sm);background:var(--paper);color:var(--ink);display:flex;align-items:center;justify-content:center;font-style:normal;font-size:15px}
.top span{flex:1}
.top em{font-family:var(--font-wordmark);font-style:normal;font-weight:700;letter-spacing:-0.03em}
.amt{font-size:44px;line-height:48px;font-weight:700;letter-spacing:-1px;font-variant-numeric:tabular-nums;position:relative}
.cf small{display:block;font-size:13px;line-height:18px;font-weight:600;position:relative}
.gift small{color:var(--on-dark-muted)}
.rib{position:absolute;inset:0}
.rib rect,.rib path,.rib circle{fill:var(--tint)}
""", """<div class="wrap">
<div class="cf credit" role="img" aria-label="Your credits at Taquería Orinoco: MX$1,250"><div class="top"><i>T</i><span>Taquería Orinoco</span><em>mesita.</em></div><div><div class="amt">MX$1,250</div><small>Credits</small></div></div>
<div class="cf gift" role="img" aria-label="Gift Card for Taquería Orinoco: MX$500"><svg class="rib" viewBox="0 0 320 202" preserveAspectRatio="none" aria-hidden="true"><rect x="250" y="0" width="14" height="202"/><rect x="0" y="86" width="320" height="14"/><g transform="translate(218.6 67.4) scale(1.6)"><path d="M24 16C14 2 2 4 4 14c2 8 12 6 20 2Z"/><path d="M24 16C34 2 46 4 44 14c-2 8-12 6-20 2Z"/><path d="M22 17l-6 13 4-1 4-11Z"/><path d="M26 17l6 13-4-1-4-11Z"/><circle cx="24" cy="16" r="4.5"/></g></svg><div class="top"><i>T</i><span>Taquería Orinoco</span></div><div><div class="amt">MX$500</div><small>Gift Card</small></div></div>
</div>""", """
A card in the guest's wallet, at a bank card's proportions (1.586 to 1) with a 22px corner: credits at a place, or a gift.

- **Credits:** flat `tint` with dark words: the place's mark and name, the wordmark, then the amount in `money-large` over the word Credits.
- **Gift Card:** `ink`, wrapped in one pink ribbon down its right third and one across its middle, with a bow where they cross. The place above the ribbon, the amount and "Gift Card" under it.
- Flat colour only: no gradient, no gloss.
- The amount shrinks to fit one line.
- The consumer provides: the place's name and photo, and the amount.
""", "components/gift-card-face.tsx")

comp("TicketCard", "Tickets", 310, f"""
body{{background:var(--paper)}}
.tk{{border-radius:var(--radius-xl);overflow:hidden;background:var(--page)}}
.tband{{display:flex;flex-direction:column;align-items:center;gap:var(--space-xs);padding:18px var(--space-lg) 22px;background:var(--status-green);color:var(--status-green-ink);text-align:center}}
.tstat{{display:flex;align-items:center;gap:var(--space-sm);font-size:17px;line-height:22px;font-weight:600}}
.tmark{{width:24px;height:24px;border-radius:12px;background:var(--status-green-ink);color:var(--on-dark);display:flex;align-items:center;justify-content:center}}
.tbig{{font-size:44px;line-height:48px;font-weight:700;letter-spacing:-1px;font-variant-numeric:tabular-nums}}
.tline{{font-size:17px;line-height:22px;font-weight:600}}
.facts{{position:relative;padding:18px var(--space-lg) 14px;display:flex;flex-direction:column;gap:var(--space-sm)}}
.facts::before,.facts::after{{content:"";position:absolute;top:-10px;width:20px;height:20px;border-radius:10px;background:var(--paper)}}
.facts::before{{left:-10px}}.facts::after{{right:-10px}}
.fact{{display:flex;gap:var(--space-md);font-size:17px;line-height:22px;font-variant-numeric:tabular-nums}}
.fact span:first-child{{flex:1;color:var(--muted)}}
.fact.strong span{{font-weight:600;color:var(--ink)}}
""", f"""<div class="phone"><div class="tk"><div class="tband"><div class="tstat"><span class="tmark">{icon('check', 14, 3)}</span>Confirmed</div><div class="tbig">8:30 PM</div><div class="tline">Friday, 19 December</div></div><div class="facts"><div class="fact"><span>Place</span><span>Taquería Orinoco</span></div><div class="fact"><span>Guests</span><span>2</span></div><div class="fact strong"><span>Credits</span><span>MX$1,250</span></div></div></div></div>""", """
A ticket's face: a band in the status colour with the status, one big value and a line, then the facts under two notches.

- Voucher, bid, visit, refund, gift and reservation all share this card.
- The band wears the status's soft fill and dark words: a 24px round mark, the status in 17px semibold, the value in `money-large`, then what it means.
- Facts are a muted label left and the value right, 17px. A leading fact is semibold.
- The card is grey with a 22px corner on paper, and paper on the grey page; the notches take the ground's colour.
- Every amount carries its currency: MX$1,250, never $1,250.
- The consumer provides: `status`, the big value, the lines under it, and the facts.
""", "components/ticket-card.tsx")

comp("Happened", "Tickets", 220, """
body{background:var(--paper)}
.hp h3{margin:0 0 var(--space-xs);font-size:17px;line-height:22px;font-weight:600}
.ev{display:flex;align-items:center;gap:var(--space-md);min-height:32px;font-size:15px;line-height:20px}
.ev i{width:10px;height:10px;border-radius:5px;background:var(--ink);flex:none}
.ev span:nth-child(2){flex:1;font-weight:600}
.ev span:last-child{font-size:13px;color:var(--muted)}
.next{color:var(--muted)}.next i{background:var(--paper);border:2px solid var(--border)}
.bad i{background:var(--status-red-ink)}
""", """<div class="phone hp"><h3>What happened</h3><div class="ev"><i></i><span>You sent it</span><span>7:10 PM</span></div><div class="ev"><i></i><span>The place confirmed</span><span>7:12 PM</span></div><div class="ev bad"><i></i><span>Card declined</span><span>7:13 PM</span></div><div class="ev next"><i></i><span>Your visit</span><span>Fri 8:30 PM</span></div></div>""", """
A ticket's events, oldest first: a dot, what happened in 15px semibold, and when in 13px muted.

- Done is a full dark dot. Still to come is hollow and muted. What failed is a red dot.
- An event nobody can vouch for is left out, never guessed.
- Times read in the place's time zone.
- The consumer provides: `title` and `events` (`what`, `when`, `state`).
""", "components/happened.tsx")

# ---- Overlays and states
comp("EmptyState", "States", 330, BTN + f"""
body{{background:var(--paper)}}
.es{{flex:1;min-width:280px;display:flex;flex-direction:column;align-items:center;padding:40px var(--space-2xl);text-align:center}}
.eic{{width:56px;height:56px;border-radius:var(--radius-lg);background:var(--tint-soft);color:var(--tint-soft-text);display:flex;align-items:center;justify-content:center}}
.es h3{{margin:var(--space-lg) 0 0;font-size:20px;line-height:25px;font-weight:600}}
.es p{{margin:6px 0 0;max-width:265px;font-size:15px;line-height:20px;color:var(--muted)}}
.es .btn{{margin-top:var(--space-xl)}}
.es code{{margin-top:var(--space-lg);font-family:ui-monospace,Menlo,monospace;font-size:12px;color:var(--muted)}}
.err .eic{{background:var(--fill);color:var(--ink)}}
""", f"""<div class="row" style="align-items:flex-start"><div class="es"><span class="eic">{icon('heart', 28, 2)}</span><h3>Nothing liked yet</h3><p>Places you like show up here.</p><button class="btn primary">Find a place</button></div><div class="es err"><span class="eic">{icon('rotate-cw', 28, 2)}</span><h3>Something went wrong</h3><p>We could not read your tickets.</p><button class="btn tinted">Try again</button><code>req_8f3a21c0</code></div></div>""", """
A page with nothing to list, or one that failed: an icon on a soft ground, a 20px semibold title, one line, and one action.

- **Empty:** the icon chip is `tint-soft`; the action is `primary` and leads to where the list gets filled.
- **Error** (`ErrorState` in the app): the chip is grey, the title says what failed, the action is "Try again", and the request id sits under it in mono so support can find the log line. Offline shows "No connection" and no message.
- The message is one line, 30 characters wide at most, centred.
- On white, centred in the space left.
- The consumer provides: `icon`, `title`, `message`, and the action; for an error, `requestId` and `onRetry`.
""", "components/empty-state.tsx")

comp("Window", "Overlays", 300, BTN + f"""
body{{padding:0}}
.dimmed{{background:var(--dim);padding:24px 20px;min-height:300px;display:flex;align-items:center;justify-content:center}}
.win{{width:335px;max-width:100%;border-radius:var(--radius-xl);background:var(--paper);overflow:hidden;box-shadow:var(--shadow-float)}}
.wh{{height:52px;display:grid;grid-template-columns:44px 1fr 44px;align-items:center;border-bottom:1px solid var(--separator)}}
.wh h2{{margin:0;font-size:17px;line-height:22px;font-weight:600;text-align:center;grid-column:2}}
.x{{width:30px;height:30px;border-radius:15px;display:flex;align-items:center;justify-content:center;background:var(--fill);border:0;color:var(--muted);cursor:pointer;justify-self:center}}
.wb{{padding:var(--space-xl);display:flex;flex-direction:column;gap:var(--space-lg)}}
.wb p{{margin:0;font-size:15px;line-height:20px;text-align:center}}
""", f"""<div class="dimmed"><div class="win" role="dialog" aria-modal="true" aria-labelledby="wt"><div class="wh"><h2 id="wt">Add card</h2><button class="x" aria-label="Close">{icon('x', 16, 2.5)}</button></div><div class="wb"><p>Your card is saved with Stripe. Mesita never sees its number.</p><button class="btn primary">Continue</button></div></div></div>""", """
A passing choice: a white card with a 22px corner floating over the dimmed screen, a centred 17px semibold title and a round grey close mark.

- For a short choice that returns to the same page: Categories, Add card. A full step of a task is a page.
- The screen behind is `dim`; the card wears `shadow-float`, sits 20px from each side, and its body scrolls.
- The close mark is a 30px grey circle on the right, inside a 44px target.
- A destructive yes or no is the system's alert, not a window.
- The consumer provides: `title`, the body, and `onClose`.
""", "components/window.tsx")

comp("Sheet", "Overlays", 330, BTN + """
.sh{background:var(--paper);border-radius:var(--radius-xl);overflow:hidden;height:300px;display:flex;flex-direction:column;border:1px solid var(--separator)}
.sbar{height:44px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 var(--space-lg);border-bottom:1px solid var(--separator)}
.sbar button{background:none;border:0;padding:0;color:var(--tint-text);font-size:17px;justify-self:start;cursor:pointer;min-height:44px}
.sbar b{font-size:17px;font-weight:600}
.sbody{flex:1;padding:var(--space-lg);display:flex;flex-direction:column;gap:var(--space-md)}
.sbody h2{margin:0;font-size:22px;line-height:28px;font-weight:700;letter-spacing:-.2px}
.sbody p{margin:0;font-size:17px;line-height:22px;color:var(--muted)}
.sbody .btn{margin-top:auto}
""", """<div class="phone"><div class="sh" role="dialog" aria-modal="true" aria-label="Why this amount"><div class="sbar"><button>Close</button><b>Why?</b><span></span></div><div class="sbody"><h2>Why this amount</h2><p>Your bill is MX$1,250. Your credits cover MX$500, so you pay MX$750 by card.</p><button class="btn primary">Got it</button></div></div></div>""", """
A full-screen page that covers the one under it and returns to it: the bill's Why?, a country list.

- It covers the whole screen and starts under the status bar. It slides in from the right, as every page does; nothing rises from the bottom.
- Its bar says "Close" on the left in `tint-text` and its title in the centre.
- The body has 16px margins and 12px between blocks; `flush` drops the padding for a list that runs edge to edge.
- A field inside stays above the keyboard without the page doing anything.
- The consumer provides: `open`, `onClose`, the body, and optionally `flush`.
""", "components/sheet.tsx")

comp("Toast", "Overlays", 100, """
.toast{display:inline-flex;align-items:center;min-height:44px;max-width:420px;padding:0 var(--space-xl);border-radius:var(--radius-full);background:var(--ink);color:var(--on-dark);box-shadow:var(--shadow-float);font-size:15px;line-height:20px;font-weight:600}
""", """<div class="row" style="justify-content:center"><div class="toast" role="status">Reservation cancelled.</div></div>""", """
The app's one passing line: white words on a dark capsule with `shadow-float`, for 2,600 ms.

- One at a time. A new line replaces the one showing.
- A full sentence with its full stop ("Reservation cancelled."), or one word ("Liked").
- Use it only when the control that changed has left the screen. Otherwise the control's own word changes ("Saved", "Copied").
- Never for an error the guest must act on.
- The consumer provides: the line.
""", "components/toast.tsx")

# ---- Cover
T = 64
def tl(i, j, cls, wd=1, ht=1):
    return f'<rect class="{cls} t" x="{520 + i * 80}" y="{-24 + j * 80}" width="{T * wd + 16 * (wd - 1)}" height="{T * ht + 16 * (ht - 1)}"/>'

tiles = [tl(1, 0, "pink", 2, 2), tl(3, 1, "dark", 2, 1), tl(0, 1, "p200", 1, 2),
         tl(0, 0, "paper"), tl(3, 0, "dark"), tl(4, 0, "p100"), tl(5, 0, "paper"), tl(5, 1, "pink"),
         tl(1, 2, "dark"), tl(2, 2, "paper"), tl(3, 2, "p100"), tl(4, 2, "pink"), tl(5, 2, "dark"),
         tl(0, 3, "dark"), tl(1, 3, "p100"), tl(2, 3, "pink"), tl(3, 3, "paper"), tl(4, 3, "dark"), tl(5, 3, "p100")]
w("components/Cover/preview.html", f"""<!-- @dsCard height=300 -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mesita</title>
<style>
*{{box-sizing:border-box}}html,body{{margin:0}}
body{{width:960px;height:300px;position:relative;overflow:hidden;background:var(--page);font-family:var(--font-sans)}}
svg{{position:absolute;inset:0}}
.pink{{fill:var(--tint)}}.dark{{fill:var(--ink)}}.p100{{fill:var(--pink-100)}}.p200{{fill:var(--pink-200)}}.paper{{fill:var(--paper)}}
.t{{rx:var(--radius-lg)}}
.text{{position:absolute;left:32px;bottom:32px;width:440px}}
h1{{margin:0;font-family:var(--font-wordmark);font-weight:700;font-size:120px;line-height:.95;letter-spacing:-0.03em;color:var(--ink)}}
p{{margin:16px 0 0;font-size:14px;line-height:20px;color:var(--muted)}}
</style>
</head>
<body>
<!--
blocks: tint 144x144, ink 144x64, pink-200 64x144, with pink-100 and paper singles: pink, white and dark only
arrangement: a flush modular grid bleeding off the top and right, a few tiles merged two-wide and two-tall
pattern: tiles cut by the radius scale (the 'geometric, modular' row): the system is cards, tiles and rounded squares on a grid, like a shelf of apps
steps and radii: 64px tiles on a 16px gap (space-lg), every corner radius-lg
-->
<svg viewBox="0 0 960 300" width="960" height="300" aria-hidden="true">
{chr(10).join(tiles)}
</svg>
<div class="text"><h1>Mesita</h1><p>Big plain type, hairlines and capsules, in pink, white and dark.</p></div>
</body>
</html>
""")

# ------------------------------------------------------------------ brand book
w("README.md", f"""# Mesita

Mesita is where a guest finds a place to eat, reserves a table, pays the bill and buys credits ahead. This is its one design system, for every Mesita product.

**The look in one line:** big plain type, hairlines and capsules, in pink, white and dark, with green for vouchers, gold for Special vouchers, blue for bids and purple for gifts.

## The idea

Mesita should feel like it came with the phone. The type, the spacing, the grouped lists, the hairlines and the capsule buttons follow the platform's own conventions, the way a good App Store page does. What makes it Mesita is the colour: one pink, on white, with one warm dark.

The structure and behaviour of each component come from the guest app (`apps/mobile`). The look was redesigned on 2026-12-19.

## Principles

1. **Three colours, and four that mean money.** Pink, white and dark. Grey is only the ground and the hairline. Green is vouchers and Buy Credits; gold is a Special voucher; blue is Bid Credits; purple is Gift Credits. None is ever used for anything else.
2. **One pink thing per screen.** Pink is the main action. If two things are pink, one of them is not the main action.
3. **Type does the work.** A large bold title, then regular text. Size and weight make the order, not boxes or colour.
4. **Hairlines, not boxes.** One 1px `separator` between rows and around a card. No heavy borders, almost no shadow.
5. **Capsules and rounded cards.** Every standalone button is a capsule, except in `PageHeader`'s dark band, where it takes the shape of the bar under it. Every card has a 22px corner; every list a 16px one.
6. **Rows in one card.** Grouped lists, full width, equal margins. A table for rows of numbers.
7. **Say each thing once per page.**

## The standards

One of each. If a screen needs something that is not on this list, the screen is wrong, not the list.

| Thing | The standard | Never |
| --- | --- | --- |
| Colours | Pink, white, dark, and three greys | A new colour for a feature |
| Vouchers | Green, always: the card, Discounts, Buy Credits | Green on anything that is not a voucher |
| Special vouchers | Gold: the Special voucher's card | Gold on a Standard voucher, a button or a list card |
| Bid Credits | Blue, always: the tile, the button, the badge | Blue on anything that is not a bid |
| Gift Credits | Purple, always: the tile and the badge | Purple on anything that is not a gift |
| Main action | One pink capsule a screen | Two pink buttons; a red button |
| Paying | The dark capsule | Pink for the money step |
| Font | One family, three weights (400, 600, 700) | A second font; 500 or 800 |
| Text sizes | The eleven in the scale | A size in between |
| Corners | 8, 12, 16, 22, or a capsule | Any other radius |
| Spacing | 4, 8, 12, 16, 20, 24, 32 | Any other gap |
| Lines | One 1px hairline | A 2px or 3px border, except the ring on a picked voucher |
| Shadows | Card, float, segment; stack, only between stacked place cards | A new shadow |
| Button heights | 50, or 30 in a row | Any other height for a capsule |
| Rows | 44 or taller, in a grouped list | Free-standing bordered rows |
| Status | Five tones, on tickets only | A status colour on a button or a tile |

## Colour

| Role | Token | Use |
| --- | --- | --- |
| Pink | `tint` (`pink-500`) | The main button's fill, a switch that is on, a count, a selected mark. **Dark words on it, never white.** |
| Pink text | `tint-text` (`pink-600`) | A link, Back, a plain button, the lit tab. |
| Soft pink | `tint-soft` + `tint-soft-text` | The second button, an icon's square. |
| White | `paper` | Cards, lists, bars. |
| Grey ground | `page`, `fill` | Behind grouped lists; a quiet control. |
| Green | `buy-credits` + `buy-credits-wash` | Vouchers only: a voucher card, the Discounts button, a voucher badge. Dark words on it. |
| Gold | `special-credits` + `special-credits-wash` | A Special voucher's card only. Dark words on it. |
| Blue | `bid-credits` + `bid-credits-wash` | Bid Credits only: its button and its badge; also the map's you-are-here dot. White words on it. |
| Purple | `gift-credits-wash` + `gift-credits-ink` | Gift Credits only: its badge; also the map dot of a place that is Premier or sells credits. |
| Dark | `ink` | Text, the paying button, the credit tiles on Pay, the web's top bar, a picked chip or tab, a gift card. |
| Hairline | `separator` | Every line. |

- **Pink carries dark words.** `ink` on `pink-500` is 5.2:1; white on it is 3.66:1 and fails. So the main button reads "Reserve" in dark on pink.
- **Dark is the money step.** The button that pays is `ink`, so paying never looks like browsing.
- **Status is the exception.** Five soft tones (green, amber, blue, grey, red) with dark words, for ticket states only. See StatusBox.
- **Words that carry meaning:** `positive` for Open and money received, `danger` for an error and money owed.
- **Premier** is a pink pill with dark words beside a place's name. `premier-gold` is for Premier's own pages only; a Special voucher wears `special-credits`, its own token.

## Type

The system's own font on each platform: San Francisco on Apple devices, and Inter (bundled) everywhere else. Three weights: 400, 600, 700.

| Style | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `large-title` | 34 / 41 | 700 | A top-level screen's title |
| `title-1` | 28 / 34 | 700 | A feature card's title |
| `title-2` | 22 / 28 | 700 | A section's heading |
| `title-3` | 20 / 25 | 600 | A card's title |
| `headline` | 17 / 22 | 600 | A label that leads; a button |
| `body` | 17 / 22 | 400 | Running text; a row |
| `callout` | 16 / 21 | 400 | A line that explains |
| `subhead` | 15 / 20 | 400 | A second line; facts |
| `footnote` | 13 / 18 | 400 | Help under a group |
| `caption-1` | 12 / 16 | 400 | A caption, a status |
| `caption-2` | 11 / 13 | 400 | The floor |

- Body is 17px. Titles are bold and left-aligned; a bar's title is 17px semibold and centred.
- `eyebrow`: 13px semibold, uppercase, muted, over a large title or a group.
- `money-*` styles are bold with tabular figures, so digits do not jump.
- **Outfit 700** writes the word "mesita." and nothing else.
- Text grows with the reader's setting, up to 1.3 times.

## Layout

- The page margin is `space-lg` (16), the same on every side. Cards and lists are full width.
- Spacing: 4, 8, 12, 16, 20, 24, 32. Groups sit 24 apart, sections 32.
- A row or touch target is at least `size-row` (44). The main button is `size-button` (50); a small capsule in a row is 30.
- Corners: 8 an icon's square, 12 a field and a button inside a card, 16 a list and a tile, 22 a card, a capsule for every standalone button, chip and status.
- One column on a phone. On the web, cards sit beside a map or in a grid; they do not change shape.

## Surfaces and depth

- **On the grey page:** a white card or list with no border and no shadow. The white is the edge.
- **On white or over a map:** the same card with a 1px `separator` and `shadow-card`.
- **Bars** are translucent white (`bar`) with a hairline, over content that scrolls under them. The web's top bar is the one dark bar.
- `shadow-float` is only for what floats: a window, the toast.
- Loading is a still grey shape or a ring. Nothing pulses.

## Iconography

- Lucide icons, drawn as strokes: 2 by default, 2.25 in a button or a row, 2.5 for a chevron.
- Sizes: 12 in a badge, 16 in a small button, 18 in a row's square, 24 in a bar.
- In a list, an icon sits in a 30px `tint-soft` rounded square.
- A chevron is `faint`. A row that leaves the app ends in `arrow-up-right`, never a chevron.
- Mesita's own mark is in Assets, Logos. Never redraw it.

## Motion

- 150 ms for a small change (a switch, a press), 250 to 300 ms for a page, ease-out.
- A pressed control dims; it does not shrink. A page slides in from the right; nothing rises from the bottom.
- With Reduce Motion, things jump to where they end and spinners stand still.

## Voice

- **English first; product words stay English in Spanish too.** Buy Credits, Pay Bill, Bid Credits, Reserve, Premier, Credits, Voucher, Ticket, and every status word.
- **Every amount carries its currency, first, with no cents on a whole amount:** MX$1,000 or US$1,000, never $1,000.
- **Plain, short sentences.** A button is one or two words. A toast is one full sentence.
- **A number gets one line that says what it means.**
- **Mesita is a Beta.** The word is Beta, never BETA, once per screen, beside the wordmark.
- In Spanish a guest is a *comensal*, never an *invitado*.

## Accessibility

- Text is at least 4.5:1 on its ground; icons and large figures at least 3:1. `faint` is for icons only.
- Every control has a spoken label and a 44px target.
- Colour never works alone: an action has its word and its mark, a status has its word.
- Focus shows as a 2px `tint-text` ring.

## What changed from the guest app

| In the app today | In this system |
| --- | --- |
| Ink (black) main buttons with a 14px corner | Pink capsule with dark words |
| Green Buy Credits and vouchers, blue Bid Credits, purple Gift Credits | Kept, as the app has them |
| Red Reserve | Pink |
| Inter everywhere, 16px body, semibold titles | The system font, 17px body, bold titles |
| 1px `#dbdbdb` borders on every card | A hairline, or none on the grey page |
| Bordered square Back button; ink circle on the lit tab | Pink chevron Back; pink lit tab |
| Bordered tab boxes for a page's views | A segmented control |
| Wine and gold gift card; flat `#c0265e` credit card | Dark card with a pink ribbon; flat pink card |

## Not synced

- **Components are static renditions.** The app is React Native, so nothing here is its running code: {len(ORDER)} components are hand-written in HTML and CSS. There is no bundle to import.
- **Nothing in the repo wears this yet.** The apps still draw their current looks.
- **Not built:** the map and its pins, the photo carousel, the place screen's stat row with other brands' marks, the like bar with faces, and the Business side menu.
- **Icons:** the app's 157 icon files are not uploaded; they are Lucide's, by name.
- **SF is not shipped.** San Francisco shows only on Apple devices, from the system; Inter is the bundled fallback.
""")

w("assets/Logos/README.md", """# Logos

Mesita's mark, wordmark and the two lockups, each in three inks. Generated from `assets/brand/brand.json`; never redrawn, recoloured or stretched.

- **color** is `pink-500` (#fb2b7b): on `paper` and `page`.
- **black**: on a light ground where pink would fight a photo.
- **white**: on `ink` (the web's top bar, a dark tile) and on a photo under a scrim. These files are white on transparent, so they look empty on a white tile.
- `mark-*`: the symbol alone, for the tab bar's Home, an app icon, a favicon.
- `wordmark-*`: the word "mesita." alone.
- `logo-horizontal-*` and `logo-stacked-*`: mark and word together.
- `*-beta-*`: with the Beta tag. Use these while Mesita is a Beta, once per screen.
- `mark-badge`: the mark in its rounded badge.
- Keep clear space of half the mark's height on every side.
""")

# ------------------------------------------------------------------ checks
names = [t["name"] for fam in ("color", "spacing", "radius", "shadow", "opacity") for t in tokens[fam]["tokens"]]
assert len(names) == len(set(names))
colnames = {t["name"] for t in colors}
for t in colors:
    if t["value"].startswith("{"):
        assert t["value"][1:-1] in colnames, t
used = set()
for p in OUT.rglob("preview.html"):
    used |= set(re.findall(r"var\(--([A-Za-z0-9_.-]+)", p.read_text()))
missing = used - set(names) - {"font-sans", "font-wordmark"}
assert not missing, missing
(HERE / "tokens.json").write_text(json.dumps(tokens, indent=1) + "\n")
print(len(colors), "colours;", len(names), "tokens;", len(ORDER), "components")
