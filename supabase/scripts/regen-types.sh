#!/usr/bin/env bash
#
# Regenerate the committed `database.types.ts` for every app that keeps one,
# from the cloud project's live schema — no db push, no deploy.
#
# deploy.sh runs it after its repair push. Run it on its own whenever the
# project's schema changes some other way (the integration applying a merged
# migration), so the committed types match the live schema:
#
#   ./scripts/regen-types.sh
#
# The CLI asks the Management API by project id (`--project-id`), so it needs
# no `supabase link` and no database login role: the `--linked` path hung on
# "Initialising login role" in non-TTY runs (MESITA-1895, MESITA-5521). The
# call still runs under a time limit (REGEN_TYPES_TIMEOUT seconds, default
# 120). Its output goes to a temp file that replaces the committed file only
# when the call succeeded and the output is a complete types file, so a hung,
# killed or failed run leaves the committed file untouched and prints why.
#
# Fallback when the CLI fails: the Supabase MCP `generate_typescript_types`
# tool called with schemas ["graphql_public", "public"] emits the same file,
# both blocks included (MESITA-5521). Called without `schemas` it emits the
# public schema only and drops the `graphql_public` block. Diff its output
# against the committed file before committing it.

set -euo pipefail

PROJECT_REF="yjalywfzdelacdzccpgb"
SCHEMAS="public,graphql_public"
TIME_LIMIT="${REGEN_TYPES_TIMEOUT:-120}"

# Every app that keeps a committed types file (web-admin and web-landing keep
# none). deploy.sh calls this script, so this list is the only one.
WEB_REPOS=(
  "../apps/web-consumer"
)

cd "$(dirname "$0")/.."

# Runs "$@" under the time limit: timeout, else gtimeout (macOS coreutils),
# else a perl alarm. A run over the limit exits non-zero.
with_time_limit() {
  if command -v timeout > /dev/null 2>&1; then
    timeout "$TIME_LIMIT" "$@"
  elif command -v gtimeout > /dev/null 2>&1; then
    gtimeout "$TIME_LIMIT" "$@"
  else
    perl -e '
      my $limit = shift @ARGV;
      my $pid = fork() // die "fork: $!";
      if ($pid == 0) { exec @ARGV or die "exec: $!"; }
      local $SIG{ALRM} = sub { kill "TERM", $pid; sleep 2; kill "KILL", $pid; exit 124; };
      alarm $limit;
      waitpid($pid, 0);
      exit($? & 127 ? 128 + ($? & 127) : $? >> 8);
    ' "$TIME_LIMIT" "$@"
  fi
}

fail_with_fallback() {
  local target="$1" reason="$2" err_file="$3"
  echo "✖ $reason" >&2
  if [ -s "$err_file" ]; then
    echo "--- supabase CLI stderr ---" >&2
    cat "$err_file" >&2
    echo "---------------------------" >&2
  fi
  echo "  $target is untouched." >&2
  echo "  Fallback: the Supabase MCP tool generate_typescript_types with" >&2
  echo "  schemas [\"graphql_public\", \"public\"]; diff its output against" >&2
  echo "  the committed file before committing it." >&2
  exit 1
}

tmp_files=()
cleanup() {
  if [ "${#tmp_files[@]}" -gt 0 ]; then
    rm -f "${tmp_files[@]}"
  fi
}
trap cleanup EXIT

for repo in "${WEB_REPOS[@]}"; do
  target="$repo/src/lib/supabase/database.types.ts"
  if [ -d "$repo" ] && [ -f "$target" ]; then
    echo "▶ Regenerating $target (project ${PROJECT_REF}, limit ${TIME_LIMIT}s)"
    out_file="$(mktemp "${target}.XXXXXX")"
    err_file="$(mktemp "${TMPDIR:-/tmp}/regen-types-stderr.XXXXXX")"
    tmp_files+=("$out_file" "$err_file")

    status=0
    with_time_limit supabase gen types typescript \
      --project-id "$PROJECT_REF" --schema "$SCHEMAS" \
      < /dev/null > "$out_file" 2> "$err_file" || status=$?

    if [ "$status" -eq 124 ] || [ "$status" -eq 137 ] || [ "$status" -eq 143 ]; then
      fail_with_fallback "$target" "supabase gen types timed out after ${TIME_LIMIT}s (exit $status)." "$err_file"
    elif [ "$status" -ne 0 ]; then
      fail_with_fallback "$target" "supabase gen types failed (exit $status)." "$err_file"
    elif [ ! -s "$out_file" ] || ! grep -q 'export type Database' "$out_file"; then
      fail_with_fallback "$target" "supabase gen types returned no complete types file (no 'export type Database')." "$err_file"
    fi

    chmod 644 "$out_file"
    mv "$out_file" "$target"
  else
    echo "⚠ Skipping $repo (path or types file not found)"
  fi
done

echo ""
echo "OK Types regenerated. Now: cd into each app and run its typecheck/lint/build to chase any fallout."
