# Discovery

> **Distance exponent runs 0–10 (MESITA-5331, 2026-11-30).** Pato: "enable a bit higher distance exponent, i want to set it to 6 when paying bill". This wins over any 0–5 elsewhere on this page. The cap is one number used in two places: `PROXIMITY_EXPONENT_MAX` on the server and `EXPONENT_MAX` in admin, and a contract test keeps them equal. It applies to every lane's Distance exponent and to the proximity signal's exponent.

**Default location (MESITA-5008, Pato 2026-11-26).** For the moment, a guest with no device fix and no chosen pin searches from a built-in saved pin, Distrito Tec (25.6514, -100.2895, the campus point). It is not a row in `saved_locations`. An anonymous profile starts on that pin even when the phone has a fix; Current location wins only after they tap it and a fix exists. A member who already has a fix, or a chosen saved pin, keeps that. Home and Search rank from it, so the location gate stays down. Web and mobile.

**Box names (MESITA-3147, Pato 2026-11-02: "Consumer Searchbar Pipeline … Admin & Business Searchbar Pipeline").** The two Name boxes read **Consumer Searchbar Pipeline** (the guest's Search bar) and **Admin & Business Searchbar Pipeline** (admin Single Place › Find and Business › Places, one searchbar with the same caps). Labels only: the stored keys stay `name` and `name.admin`. The Admin & Business box's "Show results on an empty query" now drives both callers: admin's Find opens on the catalogue, and Business › Places shows its first page of Mesita places, most reviewed first (20 rows, `business-place-find` with an empty `q`, no Google call, no search budget).

**How a guest finds a place.** Discovery is **four Sources, four Pipelines (Name · Map · Catalog · Deep), three Signals, two Gates and one Factor (Premier)**. The model is code: `supabase/supabase/functions/_shared/discovery-surface.ts`, with an admin twin that `discovery-surface.contract.test.ts` pins equal and `discovery-surface.test.ts` checks against the call sites. The admin page header reads "Four sources, five pipelines, three signals, two gates": five boxes, because Name runs twice (Admin Name and Consumer Name). Surface law: [Rules](../../rules/README.md) §2, detailed on [Apps](../apps/README.md). The catalog: [Atlas](../atlas/README.md) + [Create · Enrich · Edit](../create-enrich-edit/README.md).

## Topics

- [A. The model](the-model.md)
- [B. The Name pipeline](name-pipeline.md)
- [C. The Map and Catalog pipelines](map-and-catalog-pipelines.md)
- [D. The Deep pipeline and the Chat Agent](deep-pipeline-and-chat-agent.md)
- [E. Premier (the one paid mark)](premier.md)
- [F. Admin Discovery](admin-discovery.md)
- [G. Known limits](known-limits.md)
- [Retired](retired.md)
