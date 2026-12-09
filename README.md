# project-template

Starting point for every new GeekSSort repository. Click **Use this template** when you create a repo, so the team rules are in place from the first commit.

## What you get

- `GIT_RULES.md` and `TEAM_BOARD.md`: the rules for git, branches, commits, pull requests, issues and the project boards
- `CLAUDE.md` and `AGENTS.md`: tell AI coding agents to follow those two files
- `CONTRIBUTING.md`, a pull request template and an issue template
- `.githooks/` (commit-msg, pre-push) and `.gitmessage`: local checks, switched on with `git config core.hooksPath .githooks`
- `.github/dependabot.yml`, `.github/CODEOWNERS`, `.gitattributes`
- `docs/` with architecture, ADR and runbook starters

## After you create a repo from this template

1. Open `GIT_RULES.md` and fill in LINEUP (`products` or `services`), BASE, SCOPES and CHECKS.
2. Edit `.github/CODEOWNERS` and `.github/dependabot.yml` for the stack.
3. Delete what does not apply, then replace this README.
4. Add the repo to the right project board (Products 3, Services 4) and to Auto-add if you use it.
5. Run `git config core.hooksPath .githooks` and `git config commit.template .gitmessage`.
6. For a client repo, add the client to the Client field on the Services board.
