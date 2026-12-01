#!/bin/sh
# dsh/install.sh — build the wrapper tree and link it into the DSH user skill root.
#
#   sh dsh/install.sh            build + link
#   sh dsh/install.sh --remove   remove only links that point into this repo
#
# The DSH user skill root is $DSH_SKILLS_DIR, defaulting to ~/.dsh/skills, which
# on this machine is a symlink to AIManager/agents/skills. Links are absolute,
# so this install is machine-local: the repository must stay at this path. Re-run
# after `git pull upstream` to refresh the generated wrappers.

set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DEST="${DSH_SKILLS_DIR:-$HOME/.dsh/skills}"

if [ ! -d "$DEST" ]; then
  echo "skill root not found: $DEST" >&2
  echo "set DSH_SKILLS_DIR to the directory DSH scans for user skills" >&2
  exit 1
fi

if [ "${1:-}" = "--remove" ]; then
  for link in "$DEST"/*; do
    [ -L "$link" ] || continue
    case "$(readlink "$link")" in
      "$REPO"/dsh/skills/*)
        rm "$link"
        echo "removed $(basename "$link")"
        ;;
    esac
  done
  exit 0
fi

NODE="${NODE:-}"
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1; then NODE=node; fi
if [ -z "$NODE" ] && [ -x "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" ]; then
  NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
fi
if [ -z "$NODE" ] && [ -n "${DSH_NODE_EXECUTABLE:-}" ]; then
  NODE="$DSH_NODE_EXECUTABLE"
  ELECTRON_RUN_AS_NODE=1
  export ELECTRON_RUN_AS_NODE
fi
if [ -z "$NODE" ]; then
  echo "no node runtime found; set NODE=/path/to/node" >&2
  exit 1
fi

"$NODE" "$REPO/dsh/build.mjs"

for dir in "$REPO"/dsh/skills/*/; do
  name=$(basename "$dir")
  ln -sfn "$dir" "$DEST/$name"
  echo "linked $name -> $dir"
done

cat <<'EOF'

Installed. Boundaries worth knowing (they are ARS-on-Claude-Code assumptions):
  - Claude hooks do not run here: the write-scope guard is prompt-level only.
  - The 4 plugin-exposed agents run inline; no independent review panel process.
  - Prompts are calibrated for Claude Opus/Sonnet; check output before trusting it.
  - Output language pair defaults to zh-tw-en; declare vi-en for Vietnamese work.
EOF
