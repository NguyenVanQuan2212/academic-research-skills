# DSH adapter (DeepSeek Harness)

Thin adapter that exposes the ARS skill trees as **DeepSeek Harness skills**. It
does not vendor, copy or modify ARS content: the skills, references, agents,
scripts and shared material stay in place, and `dsh/build.mjs` generates a
wrapper tree that makes their paths resolvable from DSH.

```
dsh/
  build.mjs     generates dsh/skills/<name>/ (gitignored build artifact)
  install.sh    builds, then links the wrappers into the DSH user skill root
  skills/       generated wrappers — SKILL.md copy + symlinks, do not edit
```

## Why a wrapper instead of pointing DSH at the repository

A DSH skill's relative resource paths resolve against **the skill's own
directory**. ARS skills mix two families:

| Family | Examples | Resolves from |
|---|---|---|
| skill-relative | `references/`, `agents/`, `templates/`, `examples/` | the skill directory |
| repo-root-relative | `shared/`, `scripts/`, `MODE_REGISTRY.md` | the repository root |

Neither the skill directory nor the repository root is correct for both, so
scanning the repo root directly leaves roughly 74 path references per skill
broken. Each wrapper directory symlinks both families (`references -> ../../academic-paper/references`,
`shared -> ../../shared`), which makes every relative path resolve as written.
A skill that ships its own `scripts/` (sr-screener) keeps it; the rest fall
through to the repository `scripts/`.

The wrapper `SKILL.md` rewrites only the frontmatter: a short DSH description
(Vietnamese triggers, an explicit "not for" clause) instead of the upstream
multi-language trigger blob, plus provenance metadata (source file, source
version, upstream commit, license). The body is the upstream text, verbatim.

## Install

```sh
sh dsh/install.sh            # build + link into ~/.dsh/skills
sh dsh/install.sh --remove   # remove only links pointing into this repo
```

`$DSH_SKILLS_DIR` overrides the target root. Links are absolute, so the install
is machine-local: keep the clone at the same path, or re-run the script after
moving it.

## Routing and cost

All five skills stay **model-invocable**, so the agent picks them up when a
request is research-related; each is also available as `/name`. That is a
deliberate trade:

- The catalog costs ~2 KB (descriptions only). Loading a skill costs its body:
  `deep-research` 13k tokens, `academic-paper` 18k, `academic-pipeline` 15k,
  `academic-paper-reviewer` 14k, `sr-screener` 8.5k, plus the `references/`
  files that body pulls in.
- Every `SKILL.md` embeds a 19-line ARS routing core that takes over intent
  classification once loaded. That is intended here: a research request should
  be routed by ARS. It must not be loaded for ordinary reading or translation
  work, which is why each description carries a "not for" clause.

To make a skill user-invocable only (`/name`, never automatic), add
`disable-model-invocation: true` to its frontmatter in `build.mjs`.

## Boundaries on this platform (disclosed, not hidden)

| ARS assumption | On DSH |
|---|---|
| Claude Code hooks (`SessionStart` announce, `PreToolUse` write-scope guard) | Do not run. The write-scope fence is prompt-level only; never represent it as enforced. |
| 4 plugin-exposed agents dispatched as subagents | Run inline. Delegation is possible through DSH subagents, but role separation is not independent error processes. |
| Prompt calibration for Claude Opus/Sonnet | Runs on the configured DSH model. Validate output against your own judgment before relying on it. |
| Default output language pair `zh-tw-en` | Declare `vi-en` (or `en-en`) explicitly for Vietnamese/English work. |
| Commands `commands/ars-*.md` | Not installed: DSH slash commands are code-registered, and these files invoke `${CLAUDE_PLUGIN_ROOT}`. Use the skills directly. |

## Update

```sh
git pull upstream main     # or your fork's sync flow
sh dsh/install.sh          # rebuilds wrappers at the new commit
```

The generated frontmatter records the commit each wrapper was built from, so a
stale install is visible in the skill's own instructions.

## License

ARS content is CC BY-NC 4.0 (© Cheng-I Wu). This adapter only adds symlinks and
rewritten frontmatter; it keeps the license and provenance metadata in every
generated `SKILL.md`. Noncommercial use only; do not redistribute as part of a
commercial product.
