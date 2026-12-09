# AGENTS.md

Read **RULES.md** first (binding rules and owner decisions). Instructions for AI coding agents working in this repo live in **CLAUDE.md** (stack, commands, ports, layout, rules, gotchas)
and the build plan lives in **PLAN.md**. Read both first. Short version: Next.js storefront and admin screens plus the Rust API in `server/`, grocery store for Papua New Guinea (the code still assumes Bangladesh until converted, RULES.md 1b),
pnpm, services under Kiri (`pnpm infra:up`), run `pnpm check:all` before finishing, money in integer minor units, never edit `server/migrations/0001-0036`.

<!-- team-rules:start -->
## Team rules (GeekSSort)
Before any git, branch, commit, pull request, issue or project board action, read and follow:
- GIT_RULES.md
- TEAM_BOARD.md
<!-- team-rules:end -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
