"use client";

// On Google: one search per line, or Google Place IDs. The place-type rule is
// the server's; there is no minimum of stars or reviews.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Button, RegionField, SelectField, TextAreaField } from "@/components/admin-ui";
import { DISCOVERY_SEARCH_BARS_HREF } from "@/app/(app)/filters-config/nav";
import { splitSearchBarInput } from "./google-place-ids";
import { estimateSearchCost } from "./search-cost";
import { MAX_QUERIES, MAX_RESULTS, RESULTS_OPTIONS } from "./search-tab-constants";

export type GoogleQuery = {
  queries: string[];
  placeIds: string[];
  regionCode: string;
  maxResultsPerQuery: number;
};

export function GoogleForm({
  busy,
  searching,
  onSearch,
}: {
  busy: boolean;
  searching: boolean;
  onSearch: (q: GoogleQuery) => void;
}) {
  const [text, setText] = useState("");
  const [regionCode, setRegionCode] = useState("");
  const [each, setEach] = useState(MAX_RESULTS);
  const { queries, placeIds } = useMemo(() => splitSearchBarInput(text), [text]);
  const count = queries.length + placeIds.length;
  const over = count > MAX_QUERIES;
  const calls = estimateSearchCost(queries.length, each, placeIds.length).totalCalls;
  const ready = !busy && count > 0 && !over;

  function submit() {
    if (ready) onSearch({ queries, placeIds, regionCode: regionCode.trim().toUpperCase(), maxResultsPerQuery: each });
  }

  return (
    <form
      className="flex flex-col gap-ds-md"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextAreaField
        label="Google searches"
        value={text}
        onChange={setText}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="One search per line"
        spellCheck={false}
        rows={2}
      />
      <div className="flex flex-wrap items-center gap-ds-md">
        <SelectField aria-label="Results per search" value={String(each)} disabled={busy} onChange={(v) => setEach(Number(v))}>
          {RESULTS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label} each
            </option>
          ))}
        </SelectField>
        <RegionField value={regionCode} onChange={setRegionCode} disabled={busy} />
        <Button type="submit" size="field" pending={searching} disabled={!ready} icon={<Search aria-hidden className="h-4 w-4" />}>
          {searching ? "Searching…" : "Search"}
        </Button>
        <span className="text-ds-muted text-ds-caption-1 tabular-nums">
          {over ? `${count} searches, ${MAX_QUERIES} at most · ` : count > 0 ? `About ${calls} Google calls · ` : ""}
          <Link href={DISCOVERY_SEARCH_BARS_HREF} className="text-ds-ink underline-offset-2 hover:underline">
            Place rules
          </Link>
        </span>
      </div>
    </form>
  );
}
