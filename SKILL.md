---
name: job-search
description: Sets up and runs a personal job search workspace. Applies to jobs whose forms need no account, logs account-needed jobs as leads, sources leads from the user's signed-in LinkedIn, and keeps every resume version. Includes a private dashboard, Gmail sync, interview prep and scheduled updates. Use when the user says "set up my job search", asks to find or apply to jobs, tailor a resume, track applications, check job emails, or prepare for an interview.
---

# Job search

This folder holds the application (`app/`) and the steps to install it. The user's own copy lives somewhere else, by default `~/job-search`.

- **No workspace yet:** follow the setup below.
- **Workspace exists:** work from that folder and follow its `AGENTS.md`.

To find an existing one, look for `~/job-search/scripts/cw.py`, then ask the user.

## Setup

Do the steps yourself and explain them in plain words. Ask one thing at a time. Allow about 20 minutes, most of it the user's answers.

**1. Download the kit, then copy the application.** Skip the download if you are already reading this from a local copy. In Claude Code, put it in the skills folder so it is there next time:

```bash
git clone https://github.com/rockysahooart/job-search-kit ~/.claude/skills/job-search
```

With any other agent, clone it to `~/job-search-kit`. If the folder already exists, run `git pull` in it instead. That folder is `<this folder>` below.

For the workspace, use `~/job-search` unless the user prefers another place. Avoid Documents, Desktop and iCloud folders on a Mac, because scheduled updates can't read them. Never copy over an existing workspace.

```bash
mkdir -p ~/job-search && cp -R <this folder>/app/. ~/job-search/ && cd ~/job-search
```

**2. Check the computer.** `python3 scripts/setup.py check` lists what is missing. It needs macOS or Linux, Python 3.9+, PostgreSQL 14+, Node.js 20+, and Chrome, Chromium or Edge. Ask before installing anything.

**3. Learn about the person.** Copy `config/settings.example.json` to `config/settings.json` and `config/profile.example.json` to `config/profile.json`. Replace every example value. Ask for their current resume and take the work history from it, word for word where you can. Then ask for:

- the job titles they want, and any they don't
- where they can work, and whether remote or hybrid is fine
- years of experience, and the most a posting may ask for
- work authorization, whether they need sponsorship, start date and salary answer

Leave anything they don't answer as `null`. Read the finished profile back to them.

**4. Build it.**

```bash
python3 scripts/setup.py local
python3 scripts/settings.py apply
python3 scripts/setup.py web
python3 scripts/workspace.py start
python3 tests/test_security.py
```

Open http://localhost:4311 for them.

**5. Approve the standard answers.** Show each drafted application answer. Save the ones they agree to with `python3 scripts/settings.py approve KEY --note "their words"`.

**6. Make the first resume.** Follow `docs/resumes.md`. They approve it before it goes anywhere.

**7. Choose how applying works.** Ask: "Should I stop before submit so you can check each application, or submit the ones that need no account myself?" Set `apply_mode` to `review` or `submit`. If they are unsure, keep `review`.

**8. Connect Gmail.** The user connects it in your own settings. Then run the first sync from the date their search began (`docs/gmail-sync.md`). It only reads.

**9. Connect the browser.** The user connects their own browser and signs in to LinkedIn themselves. Tell them that LinkedIn restricts automated tools, and let them decide whether to use this part (`docs/linkedin.md`).

**10. Fill the job feed.** `python3 scripts/job_discovery.py run` takes about ten minutes.

**11. Schedule updates.** Ask which times suit them.

- Job feed: `python3 scripts/schedule.py install --feed 08:00 13:00 --at-login`
- Gmail, interviews and leads need an agent. If yours has a scheduler, give it `docs/scheduled-update.md` as the prompt, with the workspace as its folder, and record the times: `python3 scripts/settings.py set gmail_schedule '["08:15", "17:00"]'`. If it has a command line instead, put that in `agent_command` and add `--sync 08:15 17:00`.

**12. Start.** Run `python3 scripts/cw.py to-apply`, show the best few, and offer to begin.

If a step fails, read the error, fix the cause and run it again. The setup commands are safe to repeat.
