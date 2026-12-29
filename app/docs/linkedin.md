# LinkedIn

The agent reads LinkedIn in the user's own browser, where the user is already signed in. It never signs in, and never asks for the password.

LinkedIn's terms restrict automated tools, and it can limit an account that behaves like one. Tell the user this before the first run and let them decide. Keep to one tab, a normal reading pace and a few searches a session. Stop at any warning or CAPTCHA.

Reading is the default. Never message, connect, comment, react, follow, post or use Easy Apply unless the user asks for that exact thing in chat.

## Leads from hiring posts

1. Search posts for phrases such as `"hiring" "<job title>"`, sorted by latest, for each title in `config/settings.json`.
2. Keep posts by someone hiring for a role that fits. Skip reposts, ads and training courses.
3. Open the post and note how they want people to apply. If it links to a job, open the link and check that it is still open.
4. Write the leads to `data/private/linkedin-<date>.json` and load them:

```bash
python3 scripts/load_linkedin_leads.py data/private/linkedin-2027-01-05.json
```

```json
[{
  "post_url": "https://www.linkedin.com/posts/...",
  "post_date": "2027-01-05",
  "poster_name": "Pat Example", "poster_title": "Analytics Manager",
  "company": "Hooli", "role_title": "Data Analyst",
  "location": "Remote, US", "work_arrangement": "remote",
  "how_to_apply": "Message Pat with a resume",
  "apply_methods": ["dm"],
  "apply_url": null,
  "fit": "strong", "fit_notes": "Asks for SQL and dashboards"
}]
```

`apply_methods` is any of `link`, `dm`, `email`, `comment`, `connect`. `fit` is `strong`, `good`, `stretch` or `not_a_fit`. `apply_url_status` is `open`, `closed`, `internal_only`, `not_found`, `unchecked` or `none`.

## Job listings

Search Jobs for each title, filtered to the past 24 hours. For each fit:

- **Apply on company site**: open the company's own page and add that URL with `cw.py posting`. It joins the job feed, and the agent applies if no account is needed.
- **Easy Apply only**: look for the same job on the company's site first. If it is not there, log it with `scripts/load_easy_apply.py` for the user to finish.

## Messages

Draft a message only when asked. Show it to the user, send it only after they approve it, and log it as it goes out:

```bash
python3 scripts/cw.py outreach log --channel linkedin_dm --org "Hooli" --name "Pat Example" --contact <profile URL> --message-file message.txt
python3 scripts/cw.py outreach reply --contact <profile URL>
```

## Extra password

The LinkedIn Leads page names other people. To lock it separately, set `LINKEDIN_LEADS_PASSWORD` in `web/.env.local` and restart.
