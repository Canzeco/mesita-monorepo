-- MESITA-7448 (Pato, 2026-12-18: "commerce is not exponent but factor").
-- Both ranks scored Commerce as (1 + points) ^ offersExp. It is now
-- 1 + commerceFactor × points, the arithmetic of `commerceMultiplier`
-- (_shared/discovery/pipeline-signals-score.ts). The number arrives as
-- p_config.<lane>.commerceFactor; absent reads 0, which is off. Proximity,
-- Map and City hold 0, so no order moves between this and the functions'
-- deploy. Bodies only: no signature, grant or table changes.

do $commerce$
declare
  f text;
  v_lane text;
  v_old text;
  v_def text;
begin
  foreach f in array array['catalog_rank_lanes', 'map_rank_lanes'] loop
    select pg_get_functiondef(p.oid) into strict v_def
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = f;
    foreach v_lane in array array['organic', 'ad'] loop
      v_old := format('power(1 + x.offer_points, v_%s_offers_exp)', v_lane);
      if position(v_old in v_def) = 0 or position(format('{%s,offersExp}', v_lane) in v_def) = 0 then
        raise exception 'MESITA-7448: % no longer scores Commerce the known way', f;
      end if;
      v_def := replace(v_def, v_old, format('1 + v_%s_commerce_factor * x.offer_points', v_lane));
      v_def := replace(v_def, format('{%s,offersExp}', v_lane), format('{%s,commerceFactor}', v_lane));
      v_def := replace(v_def, format('v_%s_offers_exp', v_lane), format('v_%s_commerce_factor', v_lane));
    end loop;
    execute v_def;
  end loop;
end
$commerce$;
