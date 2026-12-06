# shellcheck shell=bash
# Source local env for mesita-supabase scripts. Not executed directly.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# .env first, .env.twilio.local last: the file you just edited wins over the synced copy.
if [[ -f "${ROOT}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT}/.env"
  set +a
fi
if [[ -f "${ROOT}/.env.twilio.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT}/.env.twilio.local"
  set +a
fi
