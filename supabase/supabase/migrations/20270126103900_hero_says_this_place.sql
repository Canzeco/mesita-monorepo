-- MESITA-6278 (Pato, 2026-12-06): Taquería Orinoco's hero was a generic tray
-- of tacos while its neon storefront sat at photo 9. "The hero image must be
-- representative of the place." The analysis prompt gains NAMED (the place's
-- own name readable on a real sign) and a named facade becomes white; the
-- sorting prompt leads with a NAMED photo and a dish leads only when no photo
-- shows the place. Sentence swaps on the live prompts, so an operator's other
-- edits survive; a swap whose old sentence is gone does nothing. Idempotent.
update public.app_config
set enrichment_config = enrichment_config
  || jsonb_build_object(
    'enrichImageAnalysisPrompt', replace(replace(replace(enrichment_config->>'enrichImageAnalysisPrompt',
      E'SHAPE: square | wide | tall\nSHOWS:',
      E'SHAPE: square | wide | tall\nNAMED: yes | no (the place\'s own name is readable on a real sign, neon or facade in the photo)\nSHOWS:'),
      E'- A real sign or neon with the place\'s name, photographed in the place.\n',
      E'- A real sign or neon with the place\'s name, photographed in the place.\n- The facade or entrance when the place\'s name is readable on it and the photo is well lit and framed.\n'),
      E'- The facade or entrance.\n',
      E'- The facade or entrance with no readable name, or poorly shot.\n'),
    'enrichImageSortingPrompt', replace(replace(replace(replace(enrichment_config->>'enrichImageSortingPrompt',
      E'QUALITY (1 to 5), LIGHT, SHAPE and SHOWS.',
      E'QUALITY (1 to 5), LIGHT, SHAPE, NAMED and SHOWS.'),
      E'goes with the grays, at their end.\n\n2.',
      E'goes with the grays, at their end. Rule 2 overrides the tiers for the first photo only.\n\n2.'),
      E'2. The first photo shows the place itself: KIND room, outdoor, bar or crowd, with the highest QUALITY. For a club or nightlife bar, prefer a full room at night. For a café or brunch spot, prefer the room in daylight. For a food-first spot, the best dish may lead. A facade, a selfie, a detail or a sign never leads. If no white photo qualifies, lead with the best white photo of any kind.',
      E'2. The first photo says this place, not any place: a guest should recognise it on arrival. Lead with the best NAMED yes photo of KIND sign, facade, room, outdoor or bar with QUALITY 4 or 5, even when it is gray. Otherwise lead with KIND room, outdoor, bar or crowd, highest QUALITY: for a club or nightlife bar prefer a full room at night, for a café or brunch spot the room in daylight. A dish, spread or drink leads only when no photo shows the place, even at a food-first spot: a plate of tacos looks the same everywhere. A selfie or a detail never leads.'),
      E'Do not push them down.\n',
      E'Do not push them down. At a food-first spot, the best dish comes second.\n')
  )
where id = 1
  and enrichment_config ? 'enrichImageAnalysisPrompt'
  and enrichment_config ? 'enrichImageSortingPrompt'
  and position('NAMED' in enrichment_config->>'enrichImageSortingPrompt') = 0;
