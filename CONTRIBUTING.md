# Contributing to Data Mapper

Thanks for helping. Data Mapper is built for integration architects, including people working in air-gapped and government environments, so the bar is a tool that is correct, accessible and dependable offline. This guide covers how to get a change in; the engineering rules themselves live in [AGENTS.md](AGENTS.md), which applies to human and AI-assisted work alike.

By participating you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug** or **suggest a feature** through [GitHub issues](https://github.com/BridgingTheGapEuCom/Ensemble_programming/issues/new/choose). Search existing issues first.
- **Report a security vulnerability** privately, as described in [SECURITY.md](SECURITY.md). Never in a public issue.
- **Improve docs**: the glossary in [CONTEXT.md](CONTEXT.md), the [ADRs](docs/adr/) and the README are as much part of the project as the code.
- **Send a pull request.** For anything larger than a small fix, open an issue first so we can agree on the approach before you invest time. The roadmap is in [PLAN.md](PLAN.md).

## Development setup

You need Node 22 and npm.

```bash
git clone https://github.com/BridgingTheGapEuCom/Ensemble_programming.git
cd Ensemble_programming
npm install        # also installs the git hooks
npm run dev        # http://localhost:5173
```

`npm run check` runs every check: typecheck, lint, format check and tests. The pre-commit hook runs the same checks, so a commit that fails it doesn't land.

Before changing code in a folder, read the `AGENTS.md` in it; that's where the local rules live. Terms like *hop*, *call*, *stage* and *lineage* have exact meanings, defined in [CONTEXT.md](CONTEXT.md).

## Making a change

1. Fork the repo and branch from `develop`. Name the branch after the change: `fix/ribbon-offset`, `feat/xlsx-import`.
2. Write the test first. Logic belongs in a pure `.ts` file with a test, not in a component (see [AGENTS.md](AGENTS.md#architecture)).
3. For UI changes, check the result in a browser, using the keyboard as well as the mouse, in both light and dark themes. Accessibility (WCAG 2.2 AA) is a release gate, not a follow-up.
4. Add a changelog entry if the change is user-visible (see below).
5. Run `npm run check`.
6. Open a pull request against `develop` and fill in the template.

### Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
fix(lineage): stop tracing into sibling branches after fan-in

Tracing a field written by both branches walked back up the second
branch, lighting fields the seed's data never passes through.
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `perf`, `build`, `ci`, `chore`, `revert`. The scope is the folder or feature you changed. The body explains *why*; the diff already shows *what*. A `commit-msg` hook checks the format when you commit.

### Changelog

[CHANGELOG.md](CHANGELOG.md) follows [Keep a Changelog](https://keepachangelog.com/). If your change is user-visible or changes behaviour, add an entry under `[Unreleased]` in the same commit:

```
- **Short title** (scope): what changed, and why it matters.
```

Refactors, tests, tooling and CI changes don't need an entry.

### Pull requests

- Keep each PR to one concern. A refactor and a feature are two PRs.
- A maintainer reviews every PR. Expect questions; they're about the code, not about you.
- PRs are squash-merged: the PR becomes one commit on `develop`, titled with the PR title. So the **PR title** must follow the Conventional Commits format above too, not just your commits.

## AI-assisted contributions

You may use AI coding tools. You remain the author, and that carries obligations:

- **You understand and can explain every line you submit.** Reviewers will ask, and "the tool wrote it" is not an answer.
- **You have checked that it works**: run it, test it, and review it as critically as code from a stranger.
- **Commits and PRs carry no AI attribution.** No `Co-Authored-By` trailers naming a model or tool, no "Generated with ..." footers, and no AI service accounts as authors or committers. Accountability for a contribution rests with a person. The `commit-msg` hook rejects such trailers; many AI tools add them by default, so turn that setting off in yours.
- **Don't submit unreviewed bulk output**: mass rewrites, speculative refactors, or issues and PR descriptions written by a model and posted unread. These cost reviewers far more time than they save.

Coding agents working in this repo follow the same rules, written for them in [AGENTS.md](AGENTS.md).

## Licensing

Data Mapper is [MIT licensed](LICENSE). By submitting a contribution you agree that it is licensed under the same terms, and you confirm you have the right to submit it: it's your own work, or you have permission to contribute it.
