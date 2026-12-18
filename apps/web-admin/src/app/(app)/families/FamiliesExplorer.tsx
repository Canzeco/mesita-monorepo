"use client";

import { Tags, Shapes, ListChecks } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Chip, Collapsible, EmptyState, SearchField, SectionCard } from "@/components/admin-ui";
import type { FamiliesMap, FamilyRow, GoogleCategoryRow, TagRow } from "./highlight";

type TagGroup = {
  key: string;
  title: string;
  rows: { slug: string; label: string }[];
};

/** Tags arrive in facet order. A search keeps that order and drops empty facets. */
export function groupTags(tags: TagRow[], query: string): TagGroup[] {
  const q = query.trim().toLowerCase();
  const groups: TagGroup[] = [];
  for (const tag of tags) {
    if (q && !`${tag.label} ${tag.slug}`.toLowerCase().includes(q)) continue;
    const title = tag.facetEmoji ? `${tag.facetEmoji} ${tag.facetLabel}` : tag.facetLabel;
    const row = { slug: tag.slug, label: tag.label };
    const last = groups[groups.length - 1];
    if (last?.key === tag.facet) last.rows.push(row);
    else groups.push({ key: tag.facet, title, rows: [row] });
  }
  return groups;
}

/** A Google category matches on its readable label and its stored slug. */
function matchesCategory(row: GoogleCategoryRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || `${row.label} ${row.slug} ${row.slug.replaceAll("_", " ")}`.toLowerCase().includes(q);
}

// Categories (MESITA-2891): the Mesita Families, as many as admin-families-get
// returns, the Google categories side by side — allowed, and not allowed
// (MESITA-4680: Google's list from code; the database stores only the
// allowed, MESITA-4576) — then the tag catalog. There is no category ↔
// family matrix: a place's families are the Description step's model pick.
export function FamiliesExplorer({ map }: { map: FamiliesMap }) {
  const [categoryQuery, setCategoryQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const tagGroups = useMemo(() => groupTags(map.tags, tagQuery), [map.tags, tagQuery]);

  return (
    <div className="flex flex-col gap-6">
      <FamiliesList families={map.families} />
      <SectionCard
        icon={<ListChecks />}
        title="Google categories"
        right={<Count n={map.enabledCategories.length + map.notAllowedCategories.length} />}
      >
        <Collapsible summary={`${map.enabledCategories.length} allowed · ${map.notAllowedCategories.length} not allowed`}>
        <SearchField
          value={categoryQuery}
          onChange={setCategoryQuery}
          placeholder="Search"
          aria-label="Search Google categories"
        />
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <CategoryList
            title="Allowed on Mesita"
            rows={map.enabledCategories}
            query={categoryQuery}
          />
          <CategoryList
            title="Not allowed"
            rows={map.notAllowedCategories}
            query={categoryQuery}
          />
        </div>
        </Collapsible>
      </SectionCard>
      <TagsList
        groups={tagGroups}
        count={map.tags.length}
        query={tagQuery}
        onQuery={setTagQuery}
      />
    </div>
  );
}

/** A section's row count, muted, in the card's right slot. */
function Count({ n }: { n: number }) {
  return <span className="text-muted-foreground text-sm tabular-nums">{n}</span>;
}

function FamiliesList({ families }: { families: FamilyRow[] }) {
  // One family's meaning at a time, and only once its chip is clicked
  // (MESITA-7370, Pato: "i must not be what breakfast family means unless i
  // click that").
  const [open, setOpen] = useState<string | null>(null);
  const shown = families.find((f) => f.slug === open);
  return (
    <SectionCard
      icon={<Shapes />}
      title="Mesita Families"
      right={<Count n={families.length} />}
      subtitle="Click one to read what it means."
    >
      {families.length === 0 ? (
        <EmptyState className="mt-4">No families loaded.</EmptyState>
      ) : (
        <>
          <ul className="mt-4 flex min-w-0 flex-wrap gap-2">
            {families.map((family) => (
              <li key={family.slug}>
                <Button
                  tone={open === family.slug ? "primary" : "secondary"}
                  size="sm"
                  title={family.slug}
                  aria-expanded={open === family.slug}
                  aria-controls="family-meaning"
                  onClick={() => setOpen(open === family.slug ? null : family.slug)}
                >
                  {family.emoji ? `${family.emoji} ` : ""}
                  {family.label}
                </Button>
              </li>
            ))}
          </ul>
          <p id="family-meaning" aria-live="polite" className="text-muted-foreground min-w-0 text-sm leading-relaxed break-words">
            {shown ? (
              <span className="mt-3 block">
                <span className="text-foreground font-medium">{shown.label}.</span> {shown.meaning || "No meaning written."}
              </span>
            ) : null}
          </p>
        </>
      )}
    </SectionCard>
  );
}

function CategoryList({
  title,
  rows,
  query,
}: {
  title: string;
  rows: GoogleCategoryRow[];
  query: string;
}) {
  const visible = rows.filter((row) => matchesCategory(row, query));
  const filtered = visible.length !== rows.length;
  return (
    <div className="border-border min-w-0 rounded-xl border">
      <h3 className="border-border flex items-baseline justify-between gap-3 border-b px-3 py-2.5">
        <span className="type-eyebrow text-muted-foreground">{title}</span>
        <span className="text-muted-foreground type-label tabular-nums">
          {filtered ? `${visible.length} of ${rows.length}` : rows.length}
        </span>
      </h3>
      {visible.length === 0 ? (
        <EmptyState className="px-3">{rows.length === 0 ? "None." : "No matching categories."}</EmptyState>
      ) : (
        // Shorter on a phone, where the two lists stack, so the page still scrolls past them.
        <ul className="max-h-80 overflow-y-auto md:max-h-[32rem]">
          {visible.map((row, index) => (
            <li
              key={row.slug}
              title={row.slug}
              className={`px-3 py-2 text-sm break-words ${index % 2 === 1 ? "bg-muted/30" : ""}`}
            >
              {row.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TagsList({
  groups,
  count,
  query,
  onQuery,
}: {
  groups: TagGroup[];
  count: number;
  query: string;
  onQuery: (value: string) => void;
}) {
  return (
    <SectionCard
      icon={<Tags />}
      title="Mesita Tags"
      right={<Count n={count} />}
    >
      <Collapsible summary="The catalog, read-only">
      <SearchField
        value={query}
        onChange={onQuery}
        placeholder="Search"
        aria-label="Search Mesita Tags"
      />
      <div className="mt-4 max-h-96 space-y-5 overflow-y-auto md:max-h-[32rem]">
        {groups.length === 0 ? (
          <EmptyState>{count === 0 ? "No tags yet." : "No matching tags."}</EmptyState>
        ) : (
          groups.map((group) => (
            <div key={group.key}>
              <h3 className="text-muted-foreground type-eyebrow">
                {group.title}
                <span className="type-label ml-2 tabular-nums">{group.rows.length}</span>
              </h3>
              <ul className="mt-2 flex min-w-0 flex-wrap gap-2">
                {group.rows.map((row) => (
                  <li key={row.slug} className="max-w-full">
                    <Chip title={row.slug} className="max-w-full">
                      <span className="min-w-0 truncate">{row.label}</span>
                    </Chip>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
      </Collapsible>
    </SectionCard>
  );
}
