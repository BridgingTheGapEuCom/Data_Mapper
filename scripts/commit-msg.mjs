/**
 * commit-msg hook: enforces the commit rules in CONTRIBUTING.md.
 *
 *   1. The header is a Conventional Commit: `type(scope)!: summary`.
 *   2. No AI attribution. A person authors every commit and answers for it,
 *      so trailers and footers crediting an AI tool are rejected. Prose that
 *      mentions a tool is fine; only attribution lines are checked.
 *
 * Dependency-free on purpose: it runs on every commit, on a fresh clone, before
 * anything is built. Usage: node scripts/commit-msg.mjs <path-to-COMMIT_EDITMSG>
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const TYPES = ['feat', 'fix', 'docs', 'refactor', 'test', 'perf', 'build', 'ci', 'chore', 'revert']
const HEADER = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S`)
const MAX_HEADER = 100

// Headers git writes itself. Forcing them into the convention would fight git.
const GIT_GENERATED = [/^Merge /, /^Revert "/, /^fixup! /, /^squash! /, /^amend! /]

// Names and domains of AI coding tools, as they appear in attribution lines.
const AI =
  /claude|anthropic|copilot|chatgpt|openai|\bgpt-?\d|cursor|gemini|codex|devin|aider|windsurf|codeium|tabnine|codewhisperer|amazon q\b|grok|mistral|llama/i

const ATTRIBUTION = [
  /^co-authored-by:/i, // a trailer crediting a co-author
  /generated (with|by)\b/i, // "🤖 Generated with [Claude Code](...)" style footers
]

/**
 * @param {string} message the raw commit message
 * @returns {string[]} problems found; empty means the message is acceptable
 */
export function checkCommitMessage(message) {
  // Git strips comment lines before committing, so they never reach history.
  const lines = message.split('\n').filter((line) => !line.startsWith('#'))
  const header = lines.find((line) => line.trim() !== '') ?? ''
  const problems = []

  if (!GIT_GENERATED.some((pattern) => pattern.test(header))) {
    if (!HEADER.test(header)) {
      problems.push(
        `Header "${header}" is not a Conventional Commit. Use "type(scope): summary", ` +
          `with type one of: ${TYPES.join(', ')}.`,
      )
    }
    if (header.length > MAX_HEADER) {
      problems.push(`Header is ${header.length} characters; keep it to ${MAX_HEADER}.`)
    }
  }

  for (const line of lines) {
    if (ATTRIBUTION.some((pattern) => pattern.test(line)) && AI.test(line)) {
      problems.push(
        `"${line.trim()}" credits an AI tool. Commits carry no AI attribution: ` +
          'the person committing is the author (see CONTRIBUTING.md, "AI-assisted contributions").',
      )
    }
  }

  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: node scripts/commit-msg.mjs <commit-message-file>')
    process.exit(2)
  }
  const problems = checkCommitMessage(readFileSync(file, 'utf8'))
  if (problems.length > 0) {
    console.error(`Commit rejected:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    process.exit(1)
  }
}
