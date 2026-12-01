#!/usr/bin/env node
// dsh/build.mjs — generate the DSH skill wrappers for the ARS skill trees.
//
// Why a wrapper tree and not the skill dirs directly:
//   ARS skills use two path families at once. Skill-relative paths
//   (references/, agents/, templates/, examples/) resolve inside the skill
//   directory, while repo-root paths (shared/, scripts/, MODE_REGISTRY.md)
//   assume the repository root. DSH resolves every relative resource against
//   the skill's own directory, so neither the skill dir nor the repo root is
//   correct on its own. The wrapper directory symlinks both families, which
//   makes every relative path in the source SKILL.md resolve as written.
//
// Why the frontmatter is rewritten:
//   The upstream descriptions are long trigger blobs (mostly zh/ko/es) written
//   for another platform. DSH renders the description in the session catalog
//   and uses it for routing, so each wrapper carries one short description
//   with Vietnamese triggers and an explicit "not for" clause.
//
// The generated tree lives in dsh/skills/ and is gitignored: it is a build
// artifact. Re-run this script after `git pull upstream`.

import { readFileSync, writeFileSync, mkdirSync, symlinkSync, existsSync, rmSync, lstatSync, readdirSync, readlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repoRoot, 'dsh', 'skills')

if (outDir !== join(repoRoot, 'dsh', 'skills')) {
  throw new Error(`refusing to clear unexpected path: ${outDir}`)
}

/** Short descriptions for DSH. Keep each under ~450 characters. */
const DESCRIPTIONS = {
  'academic-paper':
    'Academic paper writing and revision workflow (11 modes: plan, outline, draft, revision, revision-coach, abstract, lit-review, format-convert, citation-check, disclosure, rebuttal-audit; APA/Chicago/MLA/IEEE/Vancouver). Use for viết bài báo, sửa bài theo reviewer comments, kiểm tra citation và danh mục tham khảo, viết abstract, chuyển format. Use academic-en-vi to translate an existing Vietnamese manuscript, and academic-pipeline for a complete project.',
  'academic-paper-reviewer':
    'Simulated peer review with a 5-seat role-separated panel: full review, re-review, quick assessment, methodology focus, Socratic guide, calibration; parses reviewer comments and audits a rebuttal draft. Use for phản biện bản thảo, tự review trước khi submit, nhận xét bài, xử lý reviewer comments, kiểm tra bản rebuttal. It produces feedback for the author, never a decision; it does not translate or format the manuscript.',
  'deep-research':
    'Deep research pipeline (8 modes, 13 roles): research question and methodology design, systematic literature search, source verification, cross-source synthesis, risk-of-bias, meta-analysis, APA report, fact-check, 3W literature scan, Socratic research dialogue. Use for tìm tài liệu, lit review, tổng quan tài liệu, fact-check, thiết kế phương pháp. For screening records use sr-screener; for writing the paper use academic-paper.',
  'sr-screener':
    'Protocol-driven study screening for systematic, scoping and rapid reviews: eligibility rules fixed from a protocol, two blinded reviewers plus an adjudicator, ordered exclusion codes, kappa/PABAK QC, PRISMA 2020 counts, RIS/EndNote/Web of Science/CSV import. Use for sàng lọc bài, screening title-abstract hoặc full-text, xử lý xung đột screening, PRISMA flow. Requires a protocol or proposal to screen against.',
  'academic-pipeline':
    'Orchestrator for the full research-to-publication pipeline: research → write → integrity check → review → revise → re-review → finalize, dispatching deep-research, academic-paper and academic-paper-reviewer with mandatory human checkpoints and audit artifacts. Use for a complete paper project end to end (làm trọn một bài từ ý tưởng đến bản cuối). For a single step, load that step\'s own skill instead.',
}

/** Subdirectories that belong to the skill itself. */
const LOCAL_DIRS = ['references', 'agents', 'templates', 'examples', 'scripts']
/** Paths that the source skills resolve from the repository root. */
const ROOT_PATHS = ['shared', 'scripts', 'MODE_REGISTRY.md']

const isDir = (p) => {
  try {
    return lstatSync(p).isDirectory()
  } catch {
    return false
  }
}
const isFile = (p) => {
  try {
    return lstatSync(p).isFile()
  } catch {
    return false
  }
}

/** Split a SKILL.md into { frontmatter, body }, tolerating CRLF. */
function splitSkill(text) {
  const src = text.replace(/\r\n/g, '\n')
  if (!src.startsWith('---\n')) throw new Error('missing frontmatter')
  const end = src.indexOf('\n---\n', 4)
  if (end < 0) throw new Error('unterminated frontmatter')
  return { frontmatter: src.slice(4, end), body: src.slice(end + 5) }
}

function yamlString(value) {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function upstreamCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const commit = upstreamCommit()
const link = (target, path, made) => {
  symlinkSync(target, path, 'dir')
  made.push(`${path.slice(outDir.length + 1)} -> ${target}`)
}


/** Discover the skills to expose: plugin.json's list, plus any directory that
 *  has a top-level SKILL.md (so an upstream addition is never silently skipped). */
function discoverSkills() {
  const fromManifest = (() => {
    try {
      const manifest = JSON.parse(readFileSync(join(repoRoot, '.claude-plugin', 'plugin.json'), 'utf8'))
      return (manifest.skills ?? []).map((s) => s.replace(/^\.\//, '').replace(/\/+$/, ''))
    } catch {
      return []
    }
  })()
  const scanned = readdirSync(repoRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFile(join(repoRoot, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
  const names = [...new Set([...fromManifest, ...scanned])]
  return names.filter((name) => isFile(join(repoRoot, name, 'SKILL.md')))
}

/** Fallback description for a skill this adapter has no hand-written text for. */
function sourceDescription(frontmatter) {
  const line = /^description:\s*(.+)$/m.exec(frontmatter)?.[1] ?? ''
  let text = line.trim()
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1)
  }
  text = text.replace(/\\"/g, '"').replace(/\s+/g, ' ').trim()
  return text.length > 480 ? `${text.slice(0, 477).trimEnd()}...` : text
}

const written = []
let linkErrors = 0
if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

for (const name of discoverSkills()) {
  const sourceDir = join(repoRoot, name)
  const sourceSkill = join(sourceDir, 'SKILL.md')

  const { frontmatter, body } = splitSkill(readFileSync(sourceSkill, 'utf8'))
  const description = DESCRIPTIONS[name] ?? sourceDescription(frontmatter)
  if (!DESCRIPTIONS[name]) console.log(`${name}: no hand-written description, using the source description`)

  const version = /version:\s*"([^"]+)"/.exec(frontmatter)?.[1] ?? 'unknown'

  const skillDir = join(outDir, name)
  mkdirSync(skillDir)

  const header = [
    '---',
    `name: ${name}`,
    `description: ${yamlString(description)}`,
    'metadata:',
    `  source: ${yamlString(`${name}/SKILL.md`)}`,
    `  source_version: ${yamlString(version)}`,
    `  upstream_commit: ${yamlString(commit)}`,
    '  license: CC-BY-NC-4.0',
    '  generated_by: dsh/build.mjs',
    '---',
    '',
    `<!-- DSH wrapper generated from ${name}/SKILL.md at ${commit}. Do not edit this copy:`,
    `     edit the source and re-run \`node dsh/build.mjs\`. Relative resource paths below`,
    `     resolve from this directory, which symlinks both ARS path families. -->`,
    '',
    '',
  ].join('\n')

  writeFileSync(join(skillDir, 'SKILL.md'), header + body)
  written.push(`dsh/skills/${name}/SKILL.md`)

  const made = []
  for (const sub of LOCAL_DIRS) {
    const source = join(sourceDir, sub)
    if (isDir(source)) link(`../../../${name}/${sub}`, join(skillDir, sub), made)
  }
  for (const p of ROOT_PATHS) {
    const isScripts = p === 'scripts'
    // A skill with its own scripts/ keeps it; only fall through to the repo root.
    if (isScripts && existsSync(join(skillDir, 'scripts'))) continue
    const source = join(repoRoot, p)
    if (!existsSync(source)) continue
    link(`../../../${p}`, join(skillDir, p), made)
  }

  console.log(`${name}: SKILL.md + ${made.length} resource links`)
}

for (const name of readdirSync(outDir)) {
  const dir = join(outDir, name)
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (lstatSync(path).isSymbolicLink() && !existsSync(path)) {
      console.error(`dead resource link: ${name}/${entry} -> ${readlinkSync(path)}`)
      linkErrors += 1
    }
  }
  for (const sub of ['shared', 'references']) {
    if (!existsSync(join(dir, sub))) {
      console.error(`missing resource directory: ${name}/${sub}`)
      linkErrors += 1
    }
  }
}

if (linkErrors > 0) {
  console.error(`\n${linkErrors} broken resource link(s); the wrapper tree is not usable as built`)
  process.exitCode = 1
}

console.log(`\nGenerated ${written.length} DSH skills in ${outDir} (upstream ${commit})`)
