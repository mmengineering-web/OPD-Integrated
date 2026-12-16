@AGENTS.md

# OPD project rules

These apply to every change. `README.md` explains the app itself.

## Security (the repo is public)

- Never commit keys, passwords, the OneDrive link, or site data (workbooks, dumps, daily reports, user names).
- Supabase: publishable (anon) keys only. Never a `service_role` key, an `sb_secret_` key, or a database password.
- Run `node scripts/check-secrets.mjs` before every push.

## Ignored folders

- `OPD Documentation/` and `OPD Skills/` stay ignored by git (see `.gitignore`). Never commit or un-ignore them.

## Language

- Answer the user in English.
- The app is English with an Indonesian (ID) switch. Every new user-facing text needs an `L(en, id)` pair from `src/lib/core/lang.js`.

## Before pushing

- Run `npm run lint` and fix errors in new or changed files. The existing `set-state-in-effect` errors are a known baseline; do not add new ones.
- Run `npm run test:unit`, plus the e2e test for the area changed.

## Git workflow

1. Make every change on a feature branch, never directly on `main`.
2. Push the branch and merge to `main` through a pull request.
3. After the branch is merged, suggest deleting it (local and remote) to keep the repo tidy.

## Tidy and documented

- Keep files tidy: no stray scratch files, dead code, or unused exports.
- Document every change: update `README.md` or the matching file in `docs/` when behaviour, setup, or routes change, and keep comments short and useful.
- Skill list for this project: `OPD Skills/README.md` (local only).
