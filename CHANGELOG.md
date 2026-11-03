# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (pre-1.0: minor versions may break).

New entries go under **[Unreleased]** in the same commit as the change, shaped `**Short title** (scope): what changed, and why it matters.` Newest first within each section.

History starts at 0.1.0 (slice 1: the chain view with field lineage, orchestrator fan-out and the theme toggle). Everything earlier is in git.

## [Unreleased]

### Added

- **Open-source project files** (repo): MIT license, contributing guide, Code of Conduct (Contributor Covenant 2.1), security policy, issue and PR templates, and `AGENTS.md` as the single instruction file for contributors and coding agents. Sets out how to contribute, including the AI policy: tools are welcome, humans author every commit.

### Changed

- **Project renamed to Data Mapper** (repo): the package, page title and docs now use the name the PoC and its stakeholders already use.
- **A re-expanded row keeps its keyboard focus position** (`chain-view`): collapsing a parent no longer resets a pane's tab stop to the first row, so expanding it again returns you to where you were.
