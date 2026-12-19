# Re-pick and the families eval

The Description step infers families only on Create and Enrich, so a better family meaning or a new model changes nothing already stored. **Re-pick** fixes that: it re-runs the families prompt alone over live places and writes the new lists, with an undo record for every change. The **families eval** is the gate in front of it: a scored test of the prompt against a hand-labelled answer key, run before any change to a family meaning or the model.

## Re-pick

**Where.** No page has a button for it: Admin's left Multiple Places (Pato, 2026-12-18, MESITA-7449), because Rebuild picks a place's families again. The Edge Function stays for the eval and for runs by the agent: `admin-families-repick`; the logic is `_shared/places/families-repick.ts`.

**Who may call it.**

- A super-admin (event source `repick-families`, the admin as actor).
- The agent with the service-role key, for the eval and for live runs (source `repick-families-agent`, no actor).
- Anyone else gets 401 or 403.

**The body.** `{ dryRun?, arm?: "repick" | "enrich", model?, place_ids?, cursor?, batch?, run_id? }`. `arm` chooses the prompt: `repick` is the one that rewrites live lists, `enrich` is the Enrich families block. A dry run never writes: without `place_ids` it counts what a run would touch; with them it returns each place's proposed families.

**What one batch does.**

1. Reads the next places after the cursor.
2. Skips a place whose list is operator-owned (`owned`), a place mid-Enrich (`generating`), and a place whose main Google category is not allowed (`category_disabled`). Re-pick never writes null: hiding a place is not a families fix.
3. Calls the model for each place, in parallel, on the texts the place already has, with the same rule, Google hint, limit and Restaurants step as Enrich ([Mesita Families](mesita-families.md)).
4. Keeps the stored list when the reply has nothing usable or is unchanged.
5. Writes only through the SQL function `admin_repick_family_keys`, which compares the list it read with the stored one and writes in one transaction. A list that changed in between is skipped as `stale`.

Every row reports one outcome: written, skipped, kept, failed or proposed. A failure on one place is a row, never a 5xx. Errors for the whole call are 400 `bad_request` and 500 `unexpected` with a correlation id.

**Undo.** Each write records an `admin_operator_events` row with the list before and after (hidden from Recent activity). To revert a run:

```sql
update places pp set family_keys = case when jsonb_typeof(e.detail->'before') = 'array' then array(select jsonb_array_elements_text(e.detail->'before')) end
from admin_operator_events e
where e.source like 'repick-families%' and e.detail->>'run_id' = '<run_id>' and pp.id = e.place_id
  and pp.family_keys is not distinct from (case when jsonb_typeof(e.detail->'after') = 'array' then array(select jsonb_array_elements_text(e.detail->'after')) end);
```

The last line leaves alone any place edited after the run. An admin database reset empties the event table, and rows older than 365 days are swept, so either ends a run's revertability.

## The families eval

Run it before changing a family meaning, the rule or the model:

```
cd supabase && deno task families-eval
```

The script (`supabase/scripts/families-eval/score.ts`) reads `answer-key.json`: 40 live places with the families two blind labellers agreed on, the contested ones left out of scoring, and each place's stored list as the snapshot. It asks `admin-families-repick` for proposals (dry run, no writes) on both arms, twice each, and scores every run against the bar:

- false picks of the retired `family` slug: at most 2;
- false picks of Bar: at most 5; of Dinner: at most 6;
- precision: at least 0.85;
- Dinner recall and Bar recall: at least 0.8 each;
- cuisine recall: no lower than the snapshot's.

It exits non-zero naming each miss and writes the full result to `result.json` beside it. Create's prompt is not gated. A rule that venue families need Google's backing was measured, gained nothing, and is not built.
