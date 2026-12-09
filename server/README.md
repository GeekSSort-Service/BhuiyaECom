# server/: the Rust API

The BhuiyaECom API (axum + sqlx, PostgreSQL): `/admin/*` for the admin screens, `/store/*` for the shop.
Copied from `rust-shop-plan` (its original README, with the standalone setup, VPS notes and screenshots, stays there).

**Ports, commands and `.env` are the repo's, not this folder's.** One `.env` and one `compose.yaml` at the repo root;
see `RULES.md` section 9 for the table. From the repo root:

| Do | Command |
|---|---|
| Run everything (database, this server in a container, nginx, observability) | `pnpm infra:up` |
| Apply migrations | `pnpm db:migrate` |
| Run this server from cargo instead of the container (same port) | `pnpm server:dev` |
| fmt + clippy + tests | `pnpm server:check` |
| Tests against a throwaway PostgreSQL (port 5478) | `pnpm server:test [-- --test <file>]` |
| Create a login | `pnpm server:staff staff-add <email> <owner\|cashier> <name>` |
| Backup / restore (database + pictures) | `pnpm backup` / `pnpm restore <time-in-file-name>` |

Layout: `src/http` routes, `src/db` queries, `src/domain` rules (no I/O), `src/jobs` background work, `src/couriers`;
`tests/` (real PostgreSQL), `migrations/` (never edit; new ones from 0037), `spec/` behaviour per area, `docs/` design,
`openapi/store-phase1.yaml` the store contract.
