-- MESITA-6197 — drop the redundant prefix index on place_media_assets.
--
-- place_media_assets_place_id_idx (place_id) is a prefix of the unique index
-- place_media_assets_place_id_source_url_key (place_id, source_url): every
-- lookup by place_id reads the unique index just as well, and the extra index
-- is written on every insert for nothing. Dropped.
--
-- Decision on the two unused search indexes (0 scans on 2026-12-05):
-- places_lat_lng_idx and place_enrichment_embedding_hnsw stay. The catalog
-- holds ~300 places, so the planner scans them whole today; the map's
-- bounding-box read and the semantic search are what the two indexes serve
-- as the catalog grows, and rebuilding an HNSW index later is the expensive
-- direction. Revisit when the catalog passes 10k places.
--
-- Idempotent. Rollback: create index place_media_assets_place_id_idx on
-- public.place_media_assets (place_id);

drop index if exists public.place_media_assets_place_id_idx;
