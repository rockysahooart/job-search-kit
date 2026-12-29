# How it fits together

```
 the user ── plain words ──▶ their agent ──▶ scripts/*.py ──▶ PostgreSQL ◀── dashboard (web/)
                               │   │                              ▲
                     Gmail ◀───┘   └──▶ browser                   │
                 (read only)     (forms, LinkedIn)       job feed (public job lists)
```

| Part | Where | Notes |
|---|---|---|
| Agent instructions | `AGENTS.md`, `docs/` | Written for any agent |
| Commands | `scripts/` | Python 3.9+ standard library and `psql` |
| Database | `data/postgres` | Listens on this computer only. Supabase is optional (`docs/cloud.md`) |
| Tables | `supabase/migrations/` | Applied once each, in order, by `scripts/migrate.py` |
| Dashboard | `web/` | Next.js at http://localhost:4311 |
| The person | `config/settings.json`, `config/profile.json` | Never committed |

## Data

- `companies`, `job_postings`, `job_feed_sources`: jobs found, and whether the form needs an account
- `applications`, `application_events`: each application and its history. Events are added, never edited, and the status follows from them
- `resume_iterations`, `resume_versions`, `resume_files`: every resume, its parent, what changed and the exact file
- `interviews`, `assessments`, `offers`, `follow_up_actions`
- `linkedin_leads`, `easy_apply_jobs`, `phone_leads`, `outreach`
- `rejection_reviews`, `feedback_items`
- `approved_answers`, `application_queue`
- `gmail_messages`, `gmail_sync_runs`: message details and a snippet, never whole emails

Facts carry `verification` (`verified`, `inferred` or `unknown`) and a source. A fact cannot be marked verified without one.

## Access

Three database roles: `career_owner` changes tables, `career_app` writes rows, `career_reader` only reads. The dashboard uses the reader, plus a few narrow functions for ticking a checklist or logging a call. `python3 tests/test_security.py` checks this.

On the user's own computer the dashboard opens without a password and refuses requests from other addresses and other sites. Anywhere else it needs a password. The user sets one by running `python3 scripts/setup.py password` in their own terminal.

## Counting

- **Rejected** and **in conversation** follow the latest event on each application.
- A reply rate counts applications old enough to have been answered.
- Merged duplicates count once.

## Changing it

Never edit a migration that has been applied. Add a new file and run `python3 scripts/migrate.py`, then `python3 tests/test_security.py`. After changing `web/`, run `python3 scripts/setup.py web` and `python3 scripts/workspace.py restart`.

`python3 scripts/workspace.py backup` saves a dated copy of the database in `data/backups`. Take one before any larger change.
