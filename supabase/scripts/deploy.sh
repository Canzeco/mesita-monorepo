#!/usr/bin/env bash
#
# Apply pending migrations to the linked Supabase project.
#
# Since MESITA-2075 a merge to main applies migrations on its own: the
# Supabase GitHub integration (Deploy to production, working dir `supabase`)
# runs them. This script is the REPAIR path for a failed integration run.
# No app keeps a generated `database.types.ts` since the web guest app was
# deleted (MESITA-6289), so there are no types to regenerate.
#
# Run from the supabase/ package root (mesita-monorepo):
#   ./scripts/deploy.sh
#
# Edge Functions are not this script's job: the integration deploys every
# function declared in config.toml on each push to main, and
# .github/workflows/supabase-deploy.yml deletes the retired ones.

set -euo pipefail

PROJECT_REF="yjalywfzdelacdzccpgb"

cd "$(dirname "$0")/.."

# Supabase CLI reads project-root .env for config.toml env(TWILIO_*).
bash scripts/sync-root-env.sh

echo "▶ Linking to project ${PROJECT_REF} ..."
supabase link --project-ref "${PROJECT_REF}"

echo "▶ Pushing pending migrations ..."
if ! supabase db push --include-all; then
  echo ""
  echo "⚠ db push failed. Read the error above before retrying; to compare the"
  echo "  migration history with the files: supabase migration list --linked"
  exit 1
fi

echo ""
echo "OK Deploy complete."
