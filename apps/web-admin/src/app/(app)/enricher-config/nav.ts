import { StackIcon, MapPinPlusIcon } from "@phosphor-icons/react/dist/ssr";

// Two sidebar entries, Creation and Updation, over the one Crenup client
// (CrenupClient's `view`; two pages since MESITA-2083, Updation since
// MESITA-3934).
//
// Creation is Models (a link to /models-config) · Create (the whole pipeline,
// MESITA-6926); Updation is Fast Update · Deep Update · Rebuild. What Create and Google Search may admit
// lives on Discovery › Search bars (DISCOVERY_SEARCH_BARS_HREF).
// THE ROUTE PREFIX IS FROZEN: /enricher-config, atlas_* columns,
// admin-*-enricher-config. Bare /enricher-config 308s to Creation.
//
// Icons (MESITA-2716): Creation adds a pin to the map, Updation stacks
// data onto it. They were a wand and refresh arrows.
export const CREATION_PARENT = {
  href: "/enricher-config/creation",
  label: "Creation",
  Icon: MapPinPlusIcon,
} as const;

// Updation (MESITA-3934; was Uprich, MESITA-3924, Pato: "create a page ... include both
// the admin configuration of Update and Enrich"): one page for Fast Update,
// Deep Update and Rebuild, one Save. The buttons keep the verbs Rebuild and
// Update; the two backends stay separate (MESITA-3844). /enricher-config/
// enrichment and /updating 308 here.
export const UPRICH_PARENT = {
  href: "/enricher-config/uprich",
  label: "Updation",
  Icon: StackIcon,
} as const;

// Editing (MESITA-2796) is gone (MESITA-3162, Pato: "there is no editing
// anymore"); /enricher-config/editing falls to [...slug] and lands on Creation.
