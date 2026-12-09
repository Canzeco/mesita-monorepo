# Atlas

**The place profile.** Atlas is the data foundation of the **Citywide Catalog**, Mesita's own catalog of every place in the city. A place carries **Google categories** (Google's own types, kept to the allowed list, the first one shown), up to seven of the twenty-five **Mesita Families** (inferred by the Description step's model) and **Mesita tags**. This domain is the profile spec: what a profile carries, who may write each field, the controlled vocabularies, the place states, and the data model of the whole store. The pipeline that fills and refreshes the profile is [Create · Enrich · Edit](../create-enrich-edit/README.md); who sees a place is [Discovery](../discovery/README.md).

"Atlas" is a namespace, not a product. It survives in admin-side symbols such as `getAtlasSettings` and as the label of Configurations › **Atlas** (`/families`); no atlas route or EF remains. Every app reads the vocabulary tables live, and Atlas prints the live row counts.

**The catalog is open at the edges.** Admin and guests can both add a missing place (admin's Find button is **Create**; the guest's is **Add to Mesita**). Adding runs Create only (Seed · Details · Description · Embedding). A full Enrich starts by itself once enough different guests have viewed the profile, or when an operator runs it. The target split is about 100 catalog places to one enriched place: the catalog is the moat. A place that is not enriched is still findable and bookable.

## Topics

- [A. The profile spec — who can edit](profile-spec.md)
- [A1. The gallery and the profile picture](gallery-and-photos.md)
- [A2. Field rules — menus, presentation, reviews, the Google mark](field-rules.md)
- [A3. Where a profile is managed](profile-management.md)
- [A4. The state of a place](place-states.md)
- [B. Taxonomy — controlled vocabularies, never TS enums](taxonomy.md)
- [B1. Google categories and the category gate](google-categories.md)
- [B2. Mesita Families](families.md)
- [C. The data model — every aggregate, as documents](data-model.md)
