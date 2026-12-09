#!/usr/bin/env bash
#
# Delete the Edge Functions that are still in the cloud after their folder
# left main.
#
# Deploying only ever adds: neither the Supabase GitHub integration nor
# `supabase functions deploy` deletes a function whose folder is gone, so it
# stays callable until something deletes its slug. This script is that
# something. .github/workflows/supabase-deploy.yml runs it on main after every
# merge that touches functions, and once a day.
#
# A cloud slug is deleted only when all of these hold:
#   · origin/main, fetched at run time, has no folder for it under
#     supabase/supabase/functions/ (a stale checkout cannot delete a live one);
#   · the commit that deleted the folder is at least 3 days old: the rollback
#     window, so reverting a deletion finds the function still deployed;
#   · origin/main still has at least 30 folders (a moved or empty tree is an
#     error, never "every function is retired");
#   · it is among the MAX_DELETE (default 5) oldest that qualify: a run
#     deletes the slugs whose folders left main first and leaves the rest for
#     the next run (daily, and after every merge that touches functions), so
#     a backlog drains a few at a time and never wedges the job (MESITA-6238).
# A cloud slug whose folder never existed on origin/main is reported, never
# deleted: it was deployed outside a merge. A slug listed in
# supabase/scripts/retired-efs-keep.txt on origin/main is kept on purpose (a
# caller outside the current code still uses it) and never deleted. Right
# before each delete the script fetches origin/main again and skips a slug
# whose folder came back or that the keep list now names.
# After the deletes it lists the cloud again: a slug still listed is deleted
# once more, and one that survives that fails the run (MESITA-3133).
#
# Usage, from anywhere in the repo (needs git, jq, the supabase CLI, and
# SUPABASE_ACCESS_TOKEN or `supabase login`):
#   supabase/scripts/cleanup-retired-efs.sh --dry-run    # print, delete nothing
#   MAX_DELETE=7 supabase/scripts/cleanup-retired-efs.sh
#
# In CI it also appends to $GITHUB_STEP_SUMMARY and writes each deleted slug
# to $CLEANUP_DELETED_FILE, which the workflow posts on the commit.
# Exit codes: 0 done or nothing to do · 1 refused or failed · 2 bad usage.

set -euo pipefail

PROJECT_REF="yjalywfzdelacdzccpgb"
FUNCTIONS_PATH="supabase/supabase/functions"
KEEP_PATH="supabase/scripts/retired-efs-keep.txt"
GRACE_HOURS=72
MIN_FOLDERS=30
MAX_DELETE="${MAX_DELETE:-5}"
VERIFY_WAIT="${VERIFY_WAIT:-10}" # seconds between the deletes and the list that checks them

say() { printf 'cleanup: %s\n' "$*"; }

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$*" >>"$GITHUB_STEP_SUMMARY"
  fi
}

die() {
  printf 'cleanup: %s\n' "$*" >&2
  summary "cleanup refused: $*"
  exit 1
}

qualify_line() {
  if [ "$1" -eq 1 ]; then echo "1 slug qualifies"; else echo "$1 slugs qualify"; fi
}

dry_run=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    *)
      echo "usage: $0 [--dry-run]   (MAX_DELETE=<n> raises the per-run cap of 5)" >&2
      exit 2
      ;;
  esac
done
case "$MAX_DELETE" in
  '' | *[!0-9]*)
    echo "cleanup: MAX_DELETE must be a whole number, got '$MAX_DELETE'" >&2
    exit 2
    ;;
esac
case "$VERIFY_WAIT" in
  '' | *[!0-9]*)
    echo "cleanup: VERIFY_WAIT must be a whole number, got '$VERIFY_WAIT'" >&2
    exit 2
    ;;
esac

for tool in git jq supabase; do
  command -v "$tool" >/dev/null || die "$tool is not on PATH"
done

root=$(git rev-parse --show-toplevel) || die "run it from inside the repo"
if [ "$(git -C "$root" rev-parse --is-shallow-repository)" = true ]; then
  die "$root is a shallow clone; deletion dates need the whole history (actions/checkout fetch-depth: 0)"
fi

git -C "$root" fetch --quiet origin main || die "git fetch origin main failed"
tree=$(git -C "$root" ls-tree -d --name-only "origin/main:$FUNCTIONS_PATH") ||
  die "origin/main has no $FUNCTIONS_PATH; if the functions moved, update FUNCTIONS_PATH in this script"
folders=$(printf '%s\n' "$tree" | awk 'NF && $0 != "_shared"' | LC_ALL=C sort)
folder_count=$(printf '%s\n' "$folders" | awk 'NF' | wc -l | tr -d ' ')
if [ "$folder_count" -lt "$MIN_FOLDERS" ]; then
  die "origin/main has $folder_count function folders under $FUNCTIONS_PATH (floor $MIN_FOLDERS); nothing deleted. If that count is right, lower MIN_FOLDERS in this script"
fi
# The keep list as origin/main has it: the slug is the text before any #.
keep=""
if git -C "$root" cat-file -e "origin/main:$KEEP_PATH" 2>/dev/null; then
  keep=$(git -C "$root" show "origin/main:$KEEP_PATH" | sed 's/#.*//' | awk 'NF { print $1 }' | LC_ALL=C sort -u) ||
    die "reading $KEEP_PATH from origin/main failed"
fi

# Prints the cloud's slugs, sorted, one per line.
list_cloud() {
  local listing slugs
  listing=$(cd "$root/supabase" && supabase functions list --project-ref "$PROJECT_REF" -o json) ||
    die "supabase functions list failed"
  slugs=$(printf '%s' "$listing" | jq -r 'if type == "array" then .[].slug else error("not a list") end') ||
    die "supabase functions list did not print a JSON list"
  printf '%s\n' "$slugs" | awk 'NF' | LC_ALL=C sort
}

cloud=$(list_cloud) || exit 1
bad=$(printf '%s\n' "$cloud" | awk 'NF && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/')
[ -z "$bad" ] || die "unexpected slug in the functions list: $bad"
say "origin/main has $folder_count function folders; the cloud has $(printf '%s\n' "$cloud" | awk 'NF' | wc -l | tr -d ' ') functions"

now=$(date +%s)
aged="" # "<deletion time> <slug>" per qualifying slug
count=0
for slug in $cloud; do
  # Whole-line, fixed-string match: a slug never matches part of another.
  if grep -Fxq -- "$slug" <<<"$folders"; then continue; fi
  if grep -Fxq -- "$slug" <<<"$keep"; then
    say "keep $slug: listed in $KEEP_PATH; not deleted"
    continue
  fi
  deleted_at=$(git -C "$root" log -1 --no-renames --diff-filter=D --format=%ct origin/main -- "$FUNCTIONS_PATH/$slug") ||
    die "git log failed for $slug"
  if [ -z "$deleted_at" ]; then
    say "skip $slug: in the cloud, but origin/main never had its folder; not deleted"
    summary "- skipped \`$slug\`: origin/main never had its folder"
    continue
  fi
  age_hours=$(((now - deleted_at) / 3600))
  if [ "$age_hours" -lt "$GRACE_HOURS" ]; then
    say "wait $slug: its folder was deleted ${age_hours}h ago; deletable after ${GRACE_HOURS}h"
    continue
  fi
  aged="$aged$deleted_at $slug"$'\n'
  count=$((count + 1))
done
# Oldest deletion first, then by slug; the first MAX_DELETE go this run.
ordered=$(printf '%s' "$aged" | awk 'NF' | LC_ALL=C sort -k1,1n -k2,2 | awk '{ print $2 }')
qualifying=$(printf '%s\n' "$ordered" | awk 'NF' | head -n "$MAX_DELETE" | paste -sd ' ' -)
later=$(printf '%s\n' "$ordered" | awk 'NF' | tail -n "+$((MAX_DELETE + 1))" | paste -sd ' ' -)

say "$(qualify_line "$count")${ordered:+: $(printf '%s\n' "$ordered" | paste -sd ' ' -)}"
if [ -n "$later" ]; then
  say "cap $MAX_DELETE: this run takes the $MAX_DELETE oldest; the next run takes $later (or dispatch the workflow with max_delete=$count)"
  summary "- cap $MAX_DELETE: left for the next run: $later"
fi
if [ "$dry_run" -eq 1 ]; then
  say "dry run: nothing deleted"
  exit 0
fi

# Deletes one slug and sets $outcome: deleted, gone (already deleted) or back
# (its folder is on origin/main again, or the keep list now names it, so it
# was left alone). Any other failure stops the run.
delete_one() {
  local slug=$1 out kept=""
  git -C "$root" fetch --quiet origin main ||
    die "fetching origin/main again failed; $slug and every slug after it not deleted"
  if git -C "$root" cat-file -e "origin/main:$KEEP_PATH" 2>/dev/null; then
    kept=$(git -C "$root" show "origin/main:$KEEP_PATH" | sed 's/#.*//' | awk 'NF { print $1 }') ||
      die "reading $KEEP_PATH from origin/main again failed; $slug and every slug after it not deleted"
  fi
  if git -C "$root" cat-file -e "origin/main:$FUNCTIONS_PATH/$slug" 2>/dev/null; then
    say "skip $slug: its folder is back on origin/main; not deleted"
    outcome=back
  elif grep -Fxq -- "$slug" <<<"$kept"; then
    say "skip $slug: $KEEP_PATH on origin/main now lists it; not deleted"
    outcome=back
  elif out=$(cd "$root/supabase" && supabase functions delete "$slug" --project-ref "$PROJECT_REF" --yes 2>&1); then
    outcome=deleted
  elif grep -q "does not exist" <<<"$out"; then
    # The registry can list a function whose blob is already gone; that is
    # the goal state, not a failure.
    say "$slug was already gone"
    outcome=gone
  else
    printf '%s\n' "$out" >&2
    die "deleting $slug failed"
  fi
}

deleted=0
attempted=""
for slug in $qualifying; do
  delete_one "$slug"
  [ "$outcome" = deleted ] || continue
  say "deleted $slug"
  summary "- deleted \`$slug\`"
  if [ -n "${CLEANUP_DELETED_FILE:-}" ]; then
    printf '%s\n' "$slug" >>"$CLEANUP_DELETED_FILE"
  fi
  deleted=$((deleted + 1))
  attempted="$attempted $slug"
done

# A delete can print "Deleted" and take the function offline yet leave it in
# the list, and the next run counts it again (CLI 2.100.0, 10 of 16 in
# MESITA-3132). A second delete clears it, so check, retry once, check again.
if [ -n "$attempted" ]; then
  sleep "$VERIFY_WAIT"
  listed=$(list_cloud) || exit 1
  retried=""
  for slug in $attempted; do
    grep -Fxq -- "$slug" <<<"$listed" || continue
    say "$slug is still listed after its delete; deleting it again"
    delete_one "$slug"
    if [ "$outcome" = deleted ]; then retried="$retried $slug"; fi
  done
  if [ -n "$retried" ]; then
    sleep "$VERIFY_WAIT"
    listed=$(list_cloud) || exit 1
    stuck=""
    for slug in $retried; do
      if grep -Fxq -- "$slug" <<<"$listed"; then stuck="$stuck $slug"; fi
    done
    [ -z "$stuck" ] ||
      die "still listed after two deletes:$stuck. Delete each by hand from supabase/ (supabase functions delete <slug> --project-ref $PROJECT_REF) until supabase functions list drops it"
  fi
fi
say "deleted $deleted of $count"
summary "cleanup: deleted $deleted of $count"
