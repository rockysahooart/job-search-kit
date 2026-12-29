# Cloud mode (optional)

Everything runs on the user's own computer by default. Cloud mode puts the database on Supabase and the dashboard on Vercel, so it opens on a phone. Both have free plans, with limits that can change, so check their pricing pages first.

These steps have not been tested from a clean start. Local mode has. The user creates the accounts and signs in to them. Never do that for them.

1. The user creates a Supabase project. Note its reference and session pooler host.
2. `python3 scripts/setup.py cloud --ref <ref> --host <pooler host>` writes `.env` and `data/private/bootstrap.sql`.
3. The user runs that file once in the Supabase SQL editor. Then delete it.
4. `python3 scripts/migrate.py`, `python3 scripts/settings.py apply`, then `python3 tests/test_security.py`.
5. The user sets a password in their own terminal: `python3 scripts/setup.py password`. A deployed dashboard stays closed without one.
6. Put this folder in a **private** GitHub repository. Check that `.gitignore` leaves out `.env`, `config/settings.json`, `config/profile.json`, `resumes/` and `data/`.
7. The user imports it in Vercel with root directory `web`, and adds the variables from `web/.env.local`.
8. In the repository's Actions settings, add the variable `SITE_URL` and the secrets named in `.github/workflows/job-discovery.yml`. The job feed then refreshes without the user's computer.

The Gmail sync still runs through the agent. A Supabase free project can pause when it is not used, and can be restored from its dashboard.
