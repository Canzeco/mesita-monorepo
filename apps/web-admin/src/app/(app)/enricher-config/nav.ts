// Creation and Updation are sections of Settings › Places (MESITA-7366), no
// longer pages: these are their addresses, for the pages that link to them.
// /enricher-config and everything under it forwards to Places.
export const CREATION_PARENT = { href: "/families#s-creation", label: "Creation" } as const;

export const UPRICH_PARENT = { href: "/families#s-updation", label: "Updation" } as const;
