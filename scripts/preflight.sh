#!/usr/bin/env bash
# scripts/preflight.sh — the write gate behind Rules I-3 and I-4: ONE implementation, every platform.
#
#   bash scripts/preflight.sh check [path]      verdict for the checkout holding <path> (default: cwd); exit 1 = no writes here
#   bash scripts/preflight.sh claude            Claude Code and Codex PreToolUse (stdin JSON); exit 2 refuses the write.
#                                               File tools, apply_patch, and a shell command that writes. A command
#                                               that does not write is allowed, including in the lobby.
#   bash scripts/preflight.sh pre-commit        git pre-commit hook (also pre-merge-commit and pre-rebase), installed by `deno task boot` / `worktree add` (or `install-hook`); exit 1 refuses the commit
#   bash scripts/preflight.sh cursor            Cursor beforeShellExecution and preToolUse (stdin JSON). Same rule,
#                                               answered as {"permission":"deny"|"allow"}.
#   bash scripts/preflight.sh session-start     Claude Code and Codex SessionStart: installs the git hook (and deno in a cloud clone), prints the verdict as context
#   bash scripts/preflight.sh install-hook [p]  write the pre-commit wrapper into the fleet's common hooks dir
#
# The rule: a repository write lands only in a WORKSPACE — a checkout a live claim names
# (`git config --worktree mesita.issue`, written by scripts/worktree.ts).
#   · the shared checkout — the main worktree sitting on `main` — is the lobby: never (I-4)
#   · a linked worktree with no claim: not yet — adopt it (`deno task worktree add MESITA-<id> --adopt <path>`)
#   · a claimed checkout whose branch carries ANOTHER issue's id: never (one issue = one branch = one worktree, I-3)
#   · a cloud clone — the main worktree on a harness branch — claimed with a `*-cloud` platform token: yes
#   · a path outside this repository (scratch, memory, another repo): not this law, allowed
# Reads, Q&A and non-code issues never reach this gate: only writes and commits do, so a
# non-code issue needs no workspace and gets none.
#
# bash and git, on purpose: this runs inside git hooks and in fresh cloud containers. The two
# JSON hooks (claude, cursor) also need one reader for their payload — jq, else deno, else
# python3 — and refuse what they cannot read rather than guess its path. Deno-side callers
# (scripts/worktree.ts `preflight`, `boot`, `add`) shell out to this file rather than
# re-implementing the rule.

set -u

SELF="$(cd "$(dirname "$0")" && pwd -P)/$(basename "$0")"
ENTER="enter it (Claude Code: EnterWorktree path=<printed path>; Cursor: open that worktree; Codex: cd into it)"
V_MSG=""
# A command's start, and the wrappers that may stand before its verb (sudo, xargs -0 -I {}, env A=1, nice -n 5, timeout 60).
LEAD='(^|[;&|`(]|&&|\|\|)[[:space:]]*'
WRAP='((sudo|xargs|env|nice|timeout|command|exec)([[:space:]]+(-[^[:space:]]*|[0-9]+[smhd]?|[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|\{\}))*[[:space:]]+)+'

say() { V_MSG=$1; }

# ── helpers ──────────────────────────────────────────────────────────────────

# The place a path reaches, the way the kernel walks it: a relative path starts at $PWD, each
# existing directory is taken physically (a symlink is followed), `..` climbs out of where the walk
# stands, and a part that does not exist yet is kept as written (mkdir -p creates it, and a later
# `..` climbs back out of it). So ws/../../lobby/x is judged in the lobby, not by its spelling.
resolve_path() {
  local p=$1 at=/ part next
  local -a parts
  case "$p" in /*) ;; *) p="$PWD/$p" ;; esac
  IFS=/ read -r -a parts <<<"$p"
  for part in "${parts[@]}"; do
    case "$part" in
      "" | .) ;;
      ..) at=${at%/*}; [ -n "$at" ] || at=/ ;;
      *)
        next=${at%/}/$part
        if [ -L "$next" ] && [ -d "$next" ]; then at=$(physical "$next") || at=$next; else at=$next; fi
        ;;
    esac
  done
  printf '%s' "$at"
}

# The nearest existing directory of a path that may not exist yet (Write creates files), physical.
existing_dir() {
  local p
  p=$(resolve_path "$1")
  while [ ! -d "$p" ] && [ "$p" != "/" ]; do p=${p%/*}; [ -n "$p" ] || p=/; done
  (cd -P "$p" 2>/dev/null && pwd -P)
}

physical() { (cd -P "$1" 2>/dev/null && pwd -P); }

common_dir() { # the repository identity: every worktree of one repo shares it
  local c
  c=$(git -C "$1" rev-parse --git-common-dir 2>/dev/null) || return 1
  case "$c" in /*) ;; *) c="$1/$c" ;; esac
  physical "$c"
}

# The main worktree anchors the fleet: the first entry of `git worktree list`.
main_worktree() {
  local m
  m=$(git -C "$1" worktree list --porcelain 2>/dev/null | sed -n '1s/^worktree //p')
  [ -n "$m" ] && physical "$m"
}

# A claim key on a checkout. `--worktree` needs extensions.worktreeConfig once the repo has
# several worktrees; scripts/worktree.ts enables it before it writes a claim, so a failure
# here means "no claim", never a guess.
claim() { git -C "$1" config --worktree --get "$2" 2>/dev/null || true; }

# MESITA_CLOUD=1|0 is an explicit override (scripts/worktree.ts passes it); otherwise the interface's
# own declaration decides: MESITA_PLATFORM=<token>-cloud (the SADLC adapter contract), or Claude
# Code's CLAUDE_CODE_REMOTE=true.
in_cloud() {
  case "${MESITA_CLOUD:-}" in
    1) return 0 ;;
    0) return 1 ;;
  esac
  case "${MESITA_PLATFORM:-}" in
    *-cloud) return 0 ;;
  esac
  [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]
}

# The JSON reader the hooks use: the first of jq, deno, python3 on this host; empty when none is.
READER=""
pick_reader() {
  local r
  for r in jq deno python3; do
    if command -v "$r" >/dev/null 2>&1; then READER=$r; return 0; fi
  done
  return 1
}

NO_READER="preflight: cannot read the tool payload (no jq, no deno): brew install jq / apt-get install -y jq, or npm install -g deno@2.9.1"

# Why a payload went unread: no reader at all, or one that could not parse it.
unread() {
  if [ -n "$READER" ]; then echo "preflight: cannot read the tool payload ($READER could not parse it)"; else echo "$NO_READER"; fi
}

# One JSON string field by dotted path (numbers index arrays) through $READER; empty when it cannot say.
jget() {
  local json=$1 path=$2
  case "$READER" in
    jq)
      printf '%s' "$json" | jq -r --arg p "$path" '($p | split(".") | map(tonumber? // .)) as $k | (try getpath($k) catch null) | if type == "string" then . else empty end' 2>/dev/null
      ;;
    deno)
      printf '%s' "$json" | deno eval --quiet --no-config '
let d = JSON.parse(await new Response(Deno.stdin.readable).text());
for (const k of Deno.args[0].split(".")) d = d !== null && typeof d === "object" ? d[k] : undefined;
if (typeof d === "string") console.log(d);' "$path" 2>/dev/null
      ;;
    python3)
      printf '%s' "$json" | python3 -c '
import json, sys
d = json.load(sys.stdin)
for k in sys.argv[1].split("."):
    if isinstance(d, list) and k.isdigit(): d = d[int(k)] if int(k) < len(d) else None
    elif isinstance(d, dict): d = d.get(k)
    else: d = None
print(d if isinstance(d, str) else "")' "$path" 2>/dev/null
      ;;
  esac
}

json_escape() { printf '%s' "$1" | tr '\n\t\r' '   ' | tr -d '\000-\010\013\014\016-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# ── what a shell command writes ──────────────────────────────────────────────
# Quoted text is dropped first, so a message that mentions `git commit` is not a command.
# Prints one target path per line and returns 0 when the command writes. Returns 1 when it
# does not: the lobby still runs git status, deno task boot, and deno task worktree add.

# The gate's reading from before it knew a quote may span lines: the fallback for a command shell_code cannot follow.
strip_quotes() { printf '%s' "$1" | sed -E "s/'[^']*'//g; s/\"[^\"]*\"//g"; }

# shell_code <command> strip|keep: the text of a command that the shell runs as commands.
#   strip  drops what the shell only passes along: quoted strings (on one line or many), comments
#          and heredoc bodies (a `<<` inside parentheses, such as $((1<<2)), opens none). A $(…) or `…` inside double quotes or an unquoted heredoc body is
#          still a command and stays. A quoted word right after `>` is that redirect's target and stays.
#   keep   keeps quoted strings and heredoc bodies too, each from the start of a line: for a
#          command that hands its text to a shell (bash -c '…', eval "…", bash <<'EOF').
# Returns 1 when the command ends inside a quote, a $(…) or a heredoc: the caller then reads it the old way.
shell_code() {
  local cmd=$1 mode=$2 out="" line rest lo chunk ch nx top prev word delim q tabs
  local -a st dp kq hd hq ht
  local n=0 hi=0 hn=0 cont=0
  local sq="'" dq='"' tab=$'\t'
  local re_c='^[^'"'"'"\$`()<#]+' re_d='^[^"\$`]+' re_h='^[^\$`]+' re_a='^([^'"'"'\]|\\.)*'"'" re_gt='>[[:space:]]*$'
  st[0]=C; dp[0]=0; kq[0]=1
  while IFS= read -r line || [ -n "$line" ]; do
    lo=""; rest=$line; prev=""; cont=0
    top=${st[$n]}
    if [ "$top" = Q ] || [ "$top" = H ]; then
      word=$line
      if [ "${ht[$hi]}" = 1 ]; then while [ "${word#"$tab"}" != "$word" ]; do word=${word#"$tab"}; done; fi
      if [ "$word" = "${hd[$hi]}" ]; then
        n=$((n - 1)); hi=$((hi + 1))
        if [ "$hi" -lt "$hn" ]; then
          n=$((n + 1)); dp[$n]=0; kq[$n]=0
          if [ "${hq[$hi]}" = 1 ]; then st[$n]=Q; else st[$n]=H; fi
        fi
        out+=$'\n'
        continue
      fi
      if [ "$top" = Q ] || [ "$mode" = keep ]; then
        [ "$mode" = keep ] && out+=$line
        out+=$'\n'
        continue
      fi
    fi
    while [ -n "$rest" ]; do
      top=${st[$n]}
      case $top in
        C | B)
          if [[ $rest =~ $re_c ]]; then
            chunk=${BASH_REMATCH[0]}; lo+=$chunk; rest=${rest:${#chunk}}; prev=${chunk:$((${#chunk} - 1))}
            continue
          fi
          ch=${rest:0:1}; nx=${rest:1:1}
          case $ch in
            "$sq" | "$dq")
              rest=${rest:1}; n=$((n + 1)); dp[$n]=0; kq[$n]=0
              if [ "$ch" = "$dq" ]; then st[$n]=D; elif [ "$prev" = '$' ]; then st[$n]=A; else st[$n]=S; fi
              if [[ $lo =~ $re_gt ]]; then kq[$n]=1; elif [ "$mode" = keep ]; then kq[$n]=1; lo+=$'\n'; fi
              ;;
            \\)
              if [ -z "$nx" ]; then cont=1; rest=""; else
                case $nx in "$sq" | "$dq" | '`') ;; *) lo+=$ch$nx ;; esac
                rest=${rest:2}; prev=$nx
              fi
              ;;
            '$')
              if [ "$nx" = "(" ]; then lo+='$('; rest=${rest:2}; n=$((n + 1)); st[$n]=C; dp[$n]=0; kq[$n]=1; prev='('
              else lo+='$'; rest=${rest:1}; prev='$'; fi
              ;;
            '`')
              lo+='`'; rest=${rest:1}; prev='`'
              if [ "$top" = B ]; then n=$((n - 1)); else n=$((n + 1)); st[$n]=B; dp[$n]=0; kq[$n]=1; fi
              ;;
            '(') lo+='('; rest=${rest:1}; prev='('; dp[$n]=$((${dp[$n]} + 1)) ;;
            ')')
              lo+=')'; rest=${rest:1}; prev=')'
              if [ "${dp[$n]}" -gt 0 ]; then dp[$n]=$((${dp[$n]} - 1)); elif [ "$top" = C ] && [ "$n" -gt 0 ]; then n=$((n - 1)); fi
              ;;
            '#')
              case $prev in
                "" | ' ' | "$tab" | ';' | '&' | '|' | '(') rest="" ;;
                *) lo+='#'; rest=${rest:1}; prev='#' ;;
              esac
              ;;
            '<')
              if [ "${rest:0:3}" = '<<<' ]; then lo+='<<<'; rest=${rest:3}; prev='<'
              elif [ "${rest:0:2}" = '<<' ] && [ "${dp[$n]}" -eq 0 ]; then
                rest=${rest:2}; tabs=0; delim=""; q=0
                if [ "${rest:0:1}" = '-' ]; then tabs=1; rest=${rest:1}; fi
                while [ "${rest:0:1}" = ' ' ] || [ "${rest:0:1}" = "$tab" ]; do rest=${rest:1}; done
                while [ -n "$rest" ]; do
                  ch=${rest:0:1}
                  case $ch in
                    "$sq" | "$dq")
                      q=1; rest=${rest:1}
                      if [[ $rest == *"$ch"* ]]; then delim+=${rest%%"$ch"*}; rest=${rest#*"$ch"}; else delim+=$rest; rest=""; fi
                      ;;
                    \\) q=1; delim+=${rest:1:1}; rest=${rest:2} ;;
                    ' ' | "$tab" | ';' | '&' | '|' | '<' | '>' | '(' | ')') break ;;
                    *) delim+=$ch; rest=${rest:1} ;;
                  esac
                done
                if [ -n "$delim" ]; then hd[$hn]=$delim; hq[$hn]=$q; ht[$hn]=$tabs; hn=$((hn + 1)); fi
                lo+="<<$delim"; prev=x
              else lo+='<'; rest=${rest:1}; prev='<'; fi
              ;;
          esac
          ;;
        S)
          if [[ $rest == *"$sq"* ]]; then
            [ "${kq[$n]}" = 1 ] && lo+=${rest%%"$sq"*}
            rest=${rest#*"$sq"}; n=$((n - 1)); prev=x
          else
            [ "${kq[$n]}" = 1 ] && lo+=$rest
            rest=""
          fi
          ;;
        A)
          if [[ $rest =~ $re_a ]]; then
            chunk=${BASH_REMATCH[0]}
            [ "${kq[$n]}" = 1 ] && lo+=${chunk%"$sq"}
            rest=${rest:${#chunk}}; n=$((n - 1)); prev=x
          else
            [ "${kq[$n]}" = 1 ] && lo+=$rest
            rest=""
          fi
          ;;
        D | H)
          if [ "$top" = D ]; then chunk=$re_d; else chunk=$re_h; fi
          if [[ $rest =~ $chunk ]]; then
            chunk=${BASH_REMATCH[0]}
            [ "${kq[$n]}" = 1 ] && lo+=$chunk
            rest=${rest:${#chunk}}
            continue
          fi
          ch=${rest:0:1}; nx=${rest:1:1}
          case $ch in
            "$dq") rest=${rest:1}; n=$((n - 1)); prev=x ;;
            \\)
              [ "${kq[$n]}" = 1 ] && lo+=$ch$nx
              rest=${rest:2}
              ;;
            '$')
              if [ "$nx" = "(" ]; then lo+=' $('; rest=${rest:2}; n=$((n + 1)); st[$n]=C; dp[$n]=0; kq[$n]=1; prev='('
              else
                [ "${kq[$n]}" = 1 ] && lo+='$'
                rest=${rest:1}
              fi
              ;;
            '`') lo+=' `'; rest=${rest:1}; prev='`'; n=$((n + 1)); st[$n]=B; dp[$n]=0; kq[$n]=1 ;;
          esac
          ;;
      esac
    done
    top=${st[$n]}
    out+=$lo
    case $top in
      S | A | D) [ "${kq[$n]}" = 1 ] && out+=$'\n' ;;
      *)
        [ "$cont" = 1 ] || out+=$'\n'
        if [ "$hi" -lt "$hn" ] && [ "$top" != H ] && [ "$top" != Q ]; then
          n=$((n + 1)); dp[$n]=0; kq[$n]=0
          if [ "${hq[$hi]}" = 1 ]; then st[$n]=Q; else st[$n]=H; fi
        fi
        ;;
    esac
  done <<EOF
$cmd
EOF
  printf '%s' "$out"
  [ "$n" -eq 0 ] && [ "$hi" -eq "$hn" ]
}

# A command that hands text to a shell: what it quotes, or feeds through a heredoc, runs. It fails
# closed: a shell word anywhere outside quotes counts, bare or by path (/bin/bash) and behind any
# wrapper (env, timeout 60, sudo -u x, nohup); so do eval and source; `.` counts at a command's
# start or behind a wrapper.
RUNS_TEXT='(^|[^[:alnum:]_.-])((ba|z|da|k|fi)?sh|eval|source)([[:space:]]|$)|(^|[;&|`(]|&&|\|\|)[[:space:]]*((sudo|doas|env|nice|nohup|command|builtin|exec|time|timeout|stdbuf|xargs)([[:space:]]+[^[:space:];&|]+)*[[:space:]]+)?\.([[:space:]]|$)'

# The command as the gate reads it: shell_code's strip, its keep when the command runs text, and
# the old line-by-line strip when shell_code could not follow the command to its end.
shell_text() {
  local cmd=$1 text
  text=$(shell_code "$cmd" strip) || { strip_quotes "$cmd"; return 0; }
  if printf '%s' "$text" | grep -qE "$RUNS_TEXT"; then text=$(shell_code "$cmd" keep); fi
  printf '%s' "$text"
}

# shell_cwd <command> <cwd>: the directory the command's writes land in. A command that opens
# with `cd <dir> &&` (or `;`, or a newline), once or in a row, runs the rest there, so a relative
# target is judged there and not in the session's cwd. Only a literal, existing directory counts;
# any later cd, pushd or popd makes the place unknown, and the session's cwd is judged as before.
shell_cwd() {
  local cmd=$1 cwd=$2 at=$2 rest=$1 dir next
  local c='[:space:];&|<>()'"'"'"$`\*?~{}'
  local re='^[[:space:]]*cd[[:space:]]+(--[[:space:]]+)?("([^"$`\]+)"|'"'"'([^'"'"']+)'"'"'|([^-'"$c"']['"^$c"']*))[[:space:]]*(&&|;|'$'\n'')'
  while [[ $rest =~ $re ]]; do
    dir=${BASH_REMATCH[3]}${BASH_REMATCH[4]}${BASH_REMATCH[5]}
    case "$dir" in /*) ;; *) dir="$at/$dir" ;; esac
    next=$(physical "$dir") || break
    [ -n "$next" ] || break
    at=$next
    rest=${rest:${#BASH_REMATCH[0]}}
  done
  if [ "$at" != "$cwd" ] && shell_text "$rest" | grep -qE '(^|[^[:alnum:]_./-])(cd|pushd|popd)([[:space:]]|$)'; then at=$cwd; fi
  printf '%s' "$at"
}

# sed_escape <text>: <text> as a literal sed replacement (with # as the delimiter).
sed_escape() { printf '%s' "$1" | sed 's/[\\&#]/\\&/g'; }

# expand_home <text>: ~, $HOME, ${HOME}, $TMPDIR and ${TMPDIR} at the start of a word replaced by
# what the shell puts there, so $HOME/x is judged at the real place and not by its tail (/x).
# Each expression runs twice: one match eats the blank after it, which the next word needs.
expand_home() {
  local b='(^|[[:space:]=>;&|(`"'"'"'])' home tmp script=""
  home=$(sed_escape "${HOME:-}")
  tmp=$(sed_escape "${TMPDIR:-/tmp}")
  if [ -n "$home" ]; then
    script+='s#'"$b"'~(/|[[:space:];&|)`]|$)#\1'"$home"'\2#g;'
    script+='s#'"$b"'\$\{HOME\}#\1'"$home"'#g;'
    script+='s#'"$b"'\$HOME([^[:alnum:]_]|$)#\1'"$home"'\2#g;'
  fi
  script+='s#'"$b"'\$\{TMPDIR\}#\1'"$tmp"'#g;'
  script+='s#'"$b"'\$TMPDIR([^[:alnum:]_]|$)#\1'"$tmp"'\2#g;'
  printf '%s' "$1" | sed -E "$script$script"
}

# relative_args <stripped>: prints "." when a simple writer (rm, mv, touch, tee ...) names a
# relative path, which lands where the command runs, even when it also names an absolute one.
# cp and install write only their last argument; every other writer writes each one. Options,
# modes (755, +x), KEY=value words and absolute or home paths are not relative paths.
relative_args() {
  local seg word last verb rel=1
  while IFS= read -r seg; do
    seg=$(printf '%s' "$seg" | sed -E 's/^[;&|`(]+[[:space:]]*//' | sed -E "s/^${WRAP}//")
    verb=${seg%%[[:space:]]*}
    seg=${seg#"$verb"}
    last=""
    for word in $seg; do
      case "$word" in
        *'>'* | *'<'*) continue ;;
        -* | /* | '~'* | '$'* | *=* | [0-7][0-7][0-7] | [0-7][0-7][0-7][0-7] | [ugoa+=-]*[+=-][rwxXst]*) continue ;;
      esac
      if [ "$verb" != cp ] && [ "$verb" != install ]; then rel=0; fi
    done
    if [ "$verb" = cp ] || [ "$verb" = install ]; then
      last=""
      for word in $seg; do
        case "$word" in *'>'* | *'<'* | -*) continue ;; esac
        last=$word
      done
      case "$last" in /* | '~'* | '$'* | "") last="" ;; esac
    fi
    [ -z "$last" ] || rel=0
  done < <(printf '%s\n' "$1" | grep -oE "${LEAD}(${WRAP})?(rm|mv|cp|mkdir|touch|truncate|chmod|chown|ln|install|tee|dd|patch)([[:space:]][^;&|]*)?" || true)
  [ "$rel" -ne 0 ] || printf '.\n'
}

shell_targets() {
  local cmd=$1 stripped redir writes=1 verb=1 simple=1 w="(${WRAP})?"
  stripped=$(expand_home "$(shell_text "$cmd")")
  if printf '%s' "$cmd" | grep -qE '(^|[;&|`(]|&&|\|\|)[[:space:]]*(sudo[[:space:]]+)?(python3?|node|deno|ruby)([[:space:]]|$)' \
    && printf '%s' "$cmd" | grep -qE 'writeFile|writeFileSync|write_text|writeTextFile|Deno\.write|fs\.writeFile|os\.WriteFile|open\([^)]*['\''\"][wa]'; then
    writes=0; verb=0
  fi
  if printf '%s' "$stripped" | grep -qE "${LEAD}${w}(rm|mv|cp|mkdir|touch|truncate|chmod|chown|ln|install|tee|dd|patch)([[:space:]]|\$)"; then
    writes=0; verb=0; simple=0
  fi
  # git's own options may stand before the subcommand: git -C <dir> commit writes in <dir>.
  # pull, fetch, branch, tag and worktree stay out on purpose: the lobby runs them to read and to
  # fast-forward (git pull --ff-only), and the lobby's own refusal would block that.
  if printf '%s' "$stripped" | grep -qE "${LEAD}${w}git([[:space:]]+(-[Cc]|--git-dir|--work-tree|--namespace)[[:space:]]+[^[:space:];&|]+|[[:space:]]+-[^[:space:];&|]*)*[[:space:]]+(commit|push|merge|rebase|cherry-pick|revert|am|add|checkout|switch|reset|clean|stash|mv|rm|apply|restore|update-ref)([[:space:]]|\$)"; then
    writes=0; verb=0
  fi
  if printf '%s' "$stripped" | grep -qE "${LEAD}${w}(sed|perl)([[:space:]]+[^;&|]*)?[[:space:]](-[A-Za-z]*i|--in-place)"; then
    writes=0; verb=0
  fi
  # find that deletes or executes, a download to a file, an install, a formatter run with --write.
  if printf '%s' "$stripped" | grep -qE "${LEAD}${w}find([[:space:]]+[^;&|]*)?[[:space:]]-(delete|exec|execdir|fprint)([[:space:]]|\$)|${LEAD}${w}curl([[:space:]]+[^;&|]*)?[[:space:]](-[A-Za-z]*[oO]|--output|--remote-name)([[:space:]]|\$)|${LEAD}${w}wget([[:space:]]|\$)|${LEAD}${w}(pnpm|npm|yarn|bun)[[:space:]]+(install|i|add|ci)([[:space:]]|\$)|(^|[[:space:]])--write([[:space:]=]|\$)"; then
    writes=0; verb=0
  fi
  if printf '%s' "$stripped" | grep -qiE '(^|[;&|`(]|&&|\|\|)[[:space:]]*(Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|New-Item|Clear-Content)([[:space:]]|$)'; then
    writes=0; verb=0
  fi
  redir=$(printf '%s' "$stripped" | sed -E 's/[0-9]*>>?[[:space:]]*\/dev\/null//g; s/[0-9]*>>?&[0-9]//g; s/&>>?[[:space:]]*\/dev\/null//g')
  if printf '%s' "$redir" | grep -qE '(^|[^>=])[0-9]*>>?[[:space:]]*[^>&[:space:]]'; then
    writes=0
  fi
  [ "$writes" -eq 0 ] || return 1
  {
    printf '%s\n' "$redir" | grep -oE '[0-9]*>>?[[:space:]]*[^[:space:];&|]+' | sed -E 's/^[0-9]*>>?[[:space:]]*//' || true
    printf '%s\n' "$stripped" | grep -oE '/[^[:space:];|&<>'\''"`]+' || true
    # A simple writer's quoted absolute path is stripped from the text above and kept here.
    if [ "$simple" -eq 0 ]; then
      expand_home "$cmd" | grep -oE "[\"']/[^\"'[:space:]]+" | sed -E "s/^[\"']//" || true
    fi
    # A relative path that climbs with `..` can leave the place the command runs: it is judged
    # whole, from there (judge_targets), and not by the tail the line above pulls out of it.
    printf '%s\n' "$stripped" | grep -oE '[^[:space:];|&<>()'\''"`]+' | sed -E 's/^.*=//' | grep -E '(^|/)\.\.(/|$)' | grep -v '^/' || true
    # A simple writer's relative path lands where the command runs, even beside an absolute one.
    if [ "$simple" -eq 0 ]; then relative_args "$stripped"; fi
  } | while IFS= read -r t; do
    [ -n "$t" ] || continue
    case "$t" in
      /dev/null | /dev/stdout | /dev/stderr | /dev/fd/*) ;;
      *) printf '%s\n' "$t" ;;
    esac
  done
  # A verb that names no absolute path writes where the command runs. A path in the middle of a
  # word (apps/x.ts, origin/main) is not one, and neither is a redirect's target. A path from ~,
  # $HOME or $TMPDIR is one (expand_home has already put the real place there).
  if [ "$verb" -eq 0 ] && ! printf '%s\n' "$redir" | sed -E 's/[0-9]*>>?[[:space:]]*[^[:space:];&|]+//g' | grep -qE '(^|[[:space:]=])(~|\$\{?(HOME|TMPDIR)\}?)?/[^[:space:];|&<>'\''"`]'; then
    printf '.\n'
  fi
  return 0
}

# Codex apply_patch, and a unified diff: the file the patch names. Empty when none is readable.
patch_paths() {
  printf '%s\n' "$1" | grep -oE '\*\*\* (Update|Add|Delete) File: [^[:space:]]+' | sed -E 's/^\*\*\* (Update|Add|Delete) File: //' || true
  printf '%s\n' "$1" | grep -E '^\+\+\+ ' | sed -E 's/^\+\+\+ //; s/^[ab]\///; s/[[:space:]].*$//' | grep -vx '/dev/null' || true
  return 0
}

# 0 when every target may take a write. No target: the write lands in cwd.
judge_targets() {
  local targets=$1 cwd=$2 t target saw=1
  [ -n "$cwd" ] || cwd=$PWD
  if [ -z "$targets" ]; then
    verdict "$cwd"
    return
  fi
  while IFS= read -r t; do
    [ -n "$t" ] || continue
    saw=0
    case "$t" in
      /*) target=$t ;;
      '~' | '~/'*) target="$HOME${t#\~}" ;;
      '$HOME' | '$HOME/'*) target="$HOME${t#\$HOME}" ;;
      '${HOME}' | '${HOME}/'*) target="$HOME${t#\$\{HOME\}}" ;;
      '$TMPDIR'*) target="${TMPDIR:-/tmp}/${t#\$TMPDIR}" ;;
      '${TMPDIR}'*) target="${TMPDIR:-/tmp}/${t#\$\{TMPDIR\}}" ;;
      *) target="$cwd/$t" ;;
    esac
    verdict "$target" || return 1
  done <<EOF
$targets
EOF
  [ "$saw" -eq 0 ] || verdict "$cwd"
}

# 0 when a shell command may run: it does not write, or every place it writes may take one. A
# command that opens with `cd <dir> &&` is judged in <dir>, and <dir> is itself a target.
judge_shell() {
  local cmd=$1 cwd=$2 targets at
  [ -n "$cwd" ] || cwd=$PWD
  targets=$(shell_targets "$cmd") || return 0
  at=$(shell_cwd "$cmd" "$cwd")
  [ "$at" = "$cwd" ] || targets=$(printf '%s\n%s' "$at" "$targets")
  judge_targets "$targets" "$at"
}

# ── the verdict ──────────────────────────────────────────────────────────────

# verdict <path>: 0 = this checkout may receive writes, 1 = it may not. V_MSG explains either way.
verdict() {
  local target=$1 dir top main branch issue platform session bissue
  dir=$(existing_dir "$target")
  top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) || { say "ok: $target is outside any git checkout, not a repository write"; return 0; }
  top=$(physical "$top")
  # Scope: the fleet this hook was installed for. Another repository's checkout is not this law.
  if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
    local pc tc
    pc=$(common_dir "$CLAUDE_PROJECT_DIR" || true)
    tc=$(common_dir "$top" || true)
    if [ -n "$pc" ] && [ "$pc" != "$tc" ]; then say "ok: $top is another repository, not this fleet's law"; return 0; fi
  fi
  main=$(main_worktree "$top" || true)
  branch=$(git -C "$top" symbolic-ref --short -q HEAD 2>/dev/null || echo "(detached)")
  issue=$(claim "$top" mesita.issue)
  platform=$(claim "$top" mesita.platform)
  session=$(claim "$top" mesita.session)
  bissue=$(printf '%s' "$branch" | grep -oE 'MESITA-[0-9]+' | head -1 || true)
  if [ "$top" = "$main" ]; then
    if [ "$branch" = "main" ]; then
      say "SHARED CHECKOUT: $top is the lobby on main — the shared checkout holds no work of its own (I-4) — deno task worktree add MESITA-<id> <slug>, then $ENTER; non-code work needs no workspace"
      return 1
    fi
    if [ -z "$issue" ]; then
      if in_cloud; then
        local deno_hint=""
        command -v deno >/dev/null 2>&1 || deno_hint=" (first: npm install -g deno@2.9.1)"
        say "UNCLAIMED CLONE: $top sits on $branch with no live claim — a cloud clone becomes the issue's workspace when a claim names it (I-3) — deno task worktree add MESITA-<id> <slug> --adopt .$deno_hint, move the issue to In Progress, paste the printed claim line"
      else
        say "UNCLAIMED CHECKOUT: $top sits on $branch with no live claim — the shared checkout works only on main and never carries a claim (I-4) — git switch main && deno task worktree repair-lobby, then deno task worktree add MESITA-<id> <slug> and $ENTER"
      fi
      return 1
    fi
    case "$platform" in
      *-cloud) ;;
      *)
        say "SHARED CHECKOUT: $top carries claim $issue with platform '${platform:-none}' — only a cloud clone may claim the main worktree (I-4) — deno task worktree leave $issue once landed, then a worktree for the next issue"
        return 1
        ;;
    esac
  elif [ -z "$issue" ]; then
    say "UNCLAIMED WORKTREE: $top on $branch has no live claim — a checkout becomes a workspace when a claim names it (I-3) — deno task worktree add MESITA-<id> <slug> --adopt $top, move the issue to In Progress, paste the printed claim line"
    return 1
  fi
  if [ -n "$bissue" ] && [ "$bissue" != "$issue" ]; then
    # This hook refuses every write here, the switch back included, so the cure it names must run
    # outside the refused shell (MESITA-6410).
    if [ "$top" = "$main" ]; then
      say "CLAIM MISMATCH: cloud clone $top is claimed by $issue but sits on $branch — one code issue = one branch = one workspace, never a branch switch inside a claimed workspace (I-3); this hook now refuses every write here, the switch back included — start a new session for $bissue; $issue stays claimed here until it lands and deno task worktree leave $issue clears it"
    else
      say "CLAIM MISMATCH: $top is claimed by $issue but sits on $branch — one code issue = one branch = one worktree, never a branch switch inside a claimed workspace (I-3); this hook now refuses every write here, the switch back included — deno task worktree add $bissue <slug> files $bissue its own workspace (work there by its absolute path, or in a new session); this one stays refused until it is back on the $issue branch, a switch that has to run outside this hook"
    fi
    return 1
  fi
  if [ "$top" = "$main" ]; then
    say "ok: cloud clone $top claimed by $issue on $branch${session:+ (session $session)}"
  else
    say "ok: workspace $top claimed by $issue on $branch"
  fi
  return 0
}

# ── the git hook ─────────────────────────────────────────────────────────────

# The wrapper lives in the fleet's COMMON hooks dir, so every worktree of the repo runs it, and
# it execs the committing checkout's own copy of this file (updates flow with the tree). A cloud
# session's harness sets core.hooksPath to passthrough stubs that chain-call exactly this path.
install_hook() {
  local top=$1 common hook hp name
  common=$(common_dir "$top") || return 0
  mkdir -p "$common/hooks"
  hook="$common/hooks/pre-commit"
  if [ -f "$hook" ] && ! grep -q "mesita preflight" "$hook" 2>/dev/null; then
    echo "preflight: $hook exists and is not ours — chain 'bash scripts/preflight.sh pre-commit' into it by hand"
    return 0
  fi
  # A merge commit and a rebase write the working tree like a commit does; a fast-forward pull runs
  # none of these hooks, so the lobby still fast-forwards.
  for name in pre-commit pre-merge-commit pre-rebase; do
    hook="$common/hooks/$name"
    if [ -f "$hook" ] && ! grep -q "mesita preflight" "$hook" 2>/dev/null; then continue; fi
    cat >"$hook" <<EOF
#!/bin/sh
# mesita preflight — generated by scripts/preflight.sh install-hook; the law is scripts/preflight.sh (Rules I-3, I-4)
top=\$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
if [ -f "\$top/scripts/preflight.sh" ]; then exec bash "\$top/scripts/preflight.sh" pre-commit; fi
exit 0
EOF
    chmod +x "$hook"
  done
  hook="$common/hooks/pre-commit"
  hp=$(git -C "$top" config --get core.hooksPath 2>/dev/null || true)
  case "$hp" in
    "" | *ccr-git-hooks*) echo "preflight: pre-commit hook installed at $hook" ;;
    *) echo "preflight: core.hooksPath=$hp is set, so git runs hooks there, not $hook — chain 'bash scripts/preflight.sh pre-commit' into it by hand" ;;
  esac
}

# ── modes ────────────────────────────────────────────────────────────────────

mode_check() {
  local target=${1:-$PWD}
  if verdict "$target"; then echo "preflight: $V_MSG"; exit 0; fi
  echo "preflight: $V_MSG"
  exit 1
}

# Exit 2 is the harness's unconditional refusal; stderr is what the agent reads. Codex accepts the same.
claude_refuse() {
  printf '%s\n' "PREFLIGHT REFUSED ${1}" "$2" >&2
  exit 2
}

# No JSON reader. A named file, or a write we can see in the raw text, is refused. A read is not:
# judging the cwd instead could pass a write into the lobby, and refusing `ls` would block the lobby.
claude_unread() {
  local input=$1
  case "$input" in
    *'"file_path"'* | *'"notebook_path"'*)
      claude_refuse "${tool:-write}: the payload names a file this host could not read" "$(unread)"
      ;;
    *"git commit"* | *"git push"* | *"git merge"* | *"git rebase"* | *"git cherry-pick"* | *"git revert"* | *"git am"* | *"sed -i"* | *">>"* | *">"*)
      claude_refuse "${tool:-write}: the payload names a write this host could not read" "$(unread)"
      ;;
  esac
  exit 0
}

mode_claude() {
  local input tool cwd file cmd targets target
  input=$(cat)
  pick_reader || true
  tool=$(jget "$input" tool_name)
  if [ -z "$READER" ]; then claude_unread "$input"; fi
  cwd=$(jget "$input" cwd)
  [ -n "$cwd" ] || cwd=$(jget "$input" tool_input.working_directory)
  [ -n "$cwd" ] || cwd=$PWD
  cmd=$(jget "$input" tool_input.command)
  [ -n "$cmd" ] || cmd=$(jget "$input" command)
  case "$tool" in
    Bash | PowerShell | Shell)
      judge_shell "$cmd" "$cwd" || claude_refuse "$tool → $cwd" "$V_MSG"
      exit 0
      ;;
    apply_patch)
      targets=$(patch_paths "$cmd")
      judge_targets "$targets" "$cwd" || claude_refuse "apply_patch → $cwd" "$V_MSG"
      exit 0
      ;;
  esac
  file=$(jget "$input" tool_input.file_path)
  [ -n "$file" ] || file=$(jget "$input" tool_input.notebook_path)
  [ -n "$file" ] || file=$(jget "$input" tool_input.path)
  if [ -z "$file" ]; then
    # The payload names a file nobody here could read: the cwd is not that file's checkout, so
    # judging it instead could pass a write into the lobby.
    case "$input" in
      *'"file_path"'* | *'"notebook_path"'*)
        claude_refuse "${tool:-write}: the payload names a file this host could not read" "$(unread)"
        ;;
    esac
  fi
  target=${file:-$cwd}
  case "$target" in /*) ;; *) target="$cwd/$target" ;; esac
  if verdict "$target"; then exit 0; fi
  claude_refuse "${tool:-write} → $target" "$V_MSG"
}

mode_pre_commit() {
  local top
  top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX
  if verdict "$top"; then exit 0; fi
  printf '%s\n' "PREFLIGHT REFUSED commit in $top" "$V_MSG" "(a human may pass --no-verify; an agent never does)" >&2
  exit 1
}

cursor_deny() {
  local msg
  msg=$(json_escape "PREFLIGHT REFUSED: $1")
  printf '{"permission":"deny","user_message":"%s","agent_message":"%s"}\n' "$msg" "$msg"
  exit 0
}

cursor_allow() { printf '{"permission":"allow"}\n'; exit 0; }

cursor_shell() {
  local cmd=$1 cwd=$2
  judge_shell "$cmd" "$cwd" || cursor_deny "$V_MSG"
  cursor_allow
}

cursor_file() {
  local file=$1 cwd=$2 target
  [ -n "$file" ] || cursor_deny "the payload names a file this host could not read"
  case "$file" in
    /*) target=$file ;;
    *) target="$cwd/$file" ;;
  esac
  verdict "$target" || cursor_deny "$V_MSG"
  cursor_allow
}

mode_cursor() {
  local input tool cwd file cmd targets
  input=$(cat)
  pick_reader || true
  if [ -z "$READER" ]; then
    # The raw payload is the only text we have, so a guarded verb is refused, never waved through.
    case "$input" in
      *'"file_path"'* | *'"notebook_path"'* | *"git commit"* | *"git push"* | *"git merge"* | *"git rebase"* | *"git cherry-pick"* | *"git revert"* | *"git am"* | *"sed -i"* | *">>"* | *">"*)
        cursor_deny "${NO_READER#preflight: }"
        ;;
    esac
    cursor_allow
  fi
  tool=$(jget "$input" tool_name)
  cwd=$(jget "$input" cwd)
  [ -n "$cwd" ] || cwd=$(jget "$input" tool_input.working_directory)
  [ -n "$cwd" ] || cwd=$(jget "$input" workspace_roots.0)
  [ -n "$cwd" ] || cwd=$PWD
  cmd=$(jget "$input" command)
  [ -n "$cmd" ] || cmd=$(jget "$input" tool_input.command)
  file=$(jget "$input" tool_input.file_path)
  [ -n "$file" ] || file=$(jget "$input" tool_input.path)
  [ -n "$file" ] || file=$(jget "$input" tool_input.notebook_path)
  [ -n "$file" ] || file=$(jget "$input" file_path)
  case "$tool" in
    "" | Bash | PowerShell | Shell)
      if [ -n "$cmd" ]; then cursor_shell "$cmd" "$cwd"; fi
      ;;
    apply_patch)
      targets=$(patch_paths "$cmd")
      judge_targets "$targets" "$cwd" || cursor_deny "$V_MSG"
      cursor_allow
      ;;
    Write | Edit | Delete | NotebookEdit | MultiEdit | StrReplace)
      cursor_file "$file" "$cwd"
      ;;
  esac
  cursor_allow
}

mode_session_start() {
  local top
  top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
  if in_cloud && ! command -v deno >/dev/null 2>&1; then
    # deno.land is not reachable through the cloud egress; the npm registry is. The script
    # (boot, worktree add) needs deno; this gate does not.
    if npm install -g deno@2.9.1 >/dev/null 2>&1; then echo "preflight: installed deno 2.9.1 via npm (cloud clone)"
    else echo "preflight: deno unavailable (npm install failed) — writes are still gated; the script needs deno"; fi
  fi
  pick_reader || echo "preflight: NO JSON READER: no jq, no deno, no python3 on this host — the Edit/Write hook refuses every write it cannot read — brew install jq / apt-get install -y jq, or npm install -g deno@2.9.1"
  install_hook "$top"
  verdict "$top" || true
  echo "preflight: $V_MSG"
  # Locally a human types `deno task redeye`, and that typing is the consent. A cloud session has
  # nobody to type it, so it is handed Redeye here: --auto arms only in a cloud clone and exits
  # quietly anywhere else, which is why this line is safe on a laptop.
  if [ -r "$(dirname "$SELF")/redeye.ts" ] && command -v deno >/dev/null 2>&1; then
    (cd "$top" && deno task --quiet redeye --auto) || echo "preflight: redeye --auto failed — prompts stay on"
  fi
  exit 0
}

case "${1:-}" in
  check) mode_check "${2:-}" ;;
  claude) mode_claude ;;
  pre-commit) mode_pre_commit ;;
  cursor) mode_cursor ;;
  session-start) mode_session_start ;;
  install-hook) install_hook "$(physical "${2:-$PWD}")" ;;
  *)
    echo "usage: preflight.sh check [path] | claude | pre-commit | cursor | session-start | install-hook [path]" >&2
    exit 2
    ;;
esac
