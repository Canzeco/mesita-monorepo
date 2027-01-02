# Families

**Families is how Mesita sorts places into words a guest says.** Three vocabularies describe every place, and each is a database table read live, never a TypeScript enum: **Google categories** (Google's own place types, such as `taco_restaurant` or `wine_bar`), **Mesita Families** (twenty-five moods, such as Tacos, Brunch or Club) and **Mesita tags** (finer facts such as a terrace or live music). A value not in its table is refused by a trigger, and no model invents one.

**The mental model.** Google categories are facts: they come from Google, are kept to an allow-list, and nobody edits them. They also decide whether a place belongs on Mesita at all: the main Google category must be allowed (a place with a table where a guest sits, orders and pays), or Create refuses the place and no guest surface shows it. Families and tags are judgements: the Description step's language model infers them from the place's sources on Create and on every Enrich, within limits set on Settings › Places › Categories, and the place's team or Mesita staff may correct them. A correction sticks through later Enrich runs until someone presses Reset.

**The main flow.** Google returns a place's types. A trigger keeps the allowed ones as `google_types`, the first one shown as the place's category. The Description step reads the place's sources, the family meanings and a hint from the Google types, and returns up to seven families and up to twenty tags; code adds Restaurants to every restaurant. Guests read the families in the place's Tags box, and Discovery shows only places that have one; no guest bar filters by family. When a family's meaning or the model changes, the Re-pick tool re-runs the families prompt over live places, gated by an eval. The place profile that stores all this is [Places](../places/README.md); the step that infers it is in [Enrichment](../enrichment/README.md).

## Topics

- [Vocabularies and Mesita tags](taxonomy.md)
- [Google categories and the category gate](google-categories.md)
- [Mesita Families](mesita-families.md)
- [Re-pick and the families eval](repick-and-eval.md)
