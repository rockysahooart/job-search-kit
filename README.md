# Job Search Kit

A job hunt assistant and management platform, run by the AI agent you already use.

You talk to your agent in plain words. It finds jobs, fills in applications, tailors your resume, reads your job emails and prepares you for interviews. A private dashboard on your own computer shows where everything stands and what needs you.

It works with any agent that can run commands on your computer. Filling in forms and reading LinkedIn also need browser access, and email tracking needs Gmail access.

![The dashboard's Overview page, with the next interview, a prep checklist and counts of jobs ready to apply to](docs/images/overview.png)

*Every name in these screenshots is made up.*

**Contents:** [Setup](#setup) · [What it does](#what-it-does) · [Using it](#using-it) · [Architecture](#architecture) · [Settings](#settings) · [Your information](#your-information) · [Limits](#limits) · [Troubleshooting](#troubleshooting)

## Setup

**1. The link**

```
https://github.com/rockysahooart/job-search-kit
```

**2. The prompt for Claude**

Open Claude Code, in the terminal or in the Claude desktop app, and paste this:

```
Set up my job search with this kit: https://github.com/rockysahooart/job-search-kit

Download it, read SKILL.md, and do the setup steps with me one at a time. Ask before you install anything.
```

Claude does the rest and asks you questions along the way. Have your current resume ready and allow about 20 minutes. When it's done, your dashboard is at http://localhost:4311.

Using a different agent? Paste the same prompt into any agent that can run commands on your computer.

<details>
<summary>What the setup does, and what your computer needs</summary>

The agent will:

1. download the kit and copy the application to its own folder, `~/job-search` by default
2. read your resume and ask about the jobs you want
3. create a private database and build the dashboard
4. show you the standard application answers to approve
5. make your first resume for you to approve
6. ask whether it should stop before submit
7. help you connect Gmail and your browser
8. fill the job feed and set up a schedule

You need a Mac or Linux computer with Python 3.9+, PostgreSQL 14+, Node.js 20+ and Chrome, Chromium or Microsoft Edge. The agent checks for these and offers to install what is missing.

</details>

## What it does

### 1. Applies to jobs that need no account

Many companies take applications through Greenhouse, Lever, Ashby or Workable, where you can apply without signing up. The agent lists open jobs that fit you on those forms, reads each posting, checks that you haven't already applied, picks a resume and fills in the form in your browser.

It uses only facts from your profile and answers you have approved. When a required question has no approved answer, it asks you and saves what you say for next time.

You choose who presses submit:

| Mode | What happens |
|---|---|
| `review` (default) | The agent fills in the form and stops. You read it and submit. |
| `submit` | The agent submits forms that need no account, with a resume you approved. |

### 2. Saves the rest as leads

Workday, iCIMS, Taleo and similar sites need an account. Other forms stop at a CAPTCHA or an assessment. The agent logs these on the **Account Needed** page with the link, the reason and a resume to use. You finish them from one list.

### 3. Finds leads on LinkedIn

In a browser where you are already signed in, the agent reads hiring posts and new listings. It saves who posted, the role, how they want people to apply and how well it fits you. It only reads, unless you ask it to do something specific.

### 4. Keeps every resume version

Each version records what it came from, what changed, which application it went to and what came back. Nothing is overwritten, so you can always open the exact file a company received. The agent can compare any two versions and show the lines that differ.

| Job Feed | Account Needed | Resume Versions |
|---|---|---|
| ![Job Feed filtered to jobs that need no account](docs/images/job-feed.png) | ![List of jobs whose forms need an account](docs/images/account-needed.png) | ![Resume version history with what changed and results](docs/images/resume-versions.png) |

### Everything else

| Feature | What you get |
|---|---|
| Overview | Your next interview with its call link and checklist, the four counts above, and what to do next |
| Job feed | Matching jobs from the public job lists of about 650 companies |
| Gmail sync | Confirmations, rejections, interviews and assessments become updates on the right application |
| Interview study guide | Flashcards and a quiz for each interview, built from your own experience |
| Insights and analytics | What gets answers, why rejections happen and what to change |
| Outreach | Messages you sent to recruiters, and who replied |
| Phone leads | Front-desk numbers for companies that haven't answered, with a call script |
| Easy Apply | LinkedIn-only listings, kept for you to finish |
| Follow-ups | Applications that are due a nudge |
| Resume and cover letter PDFs | Built from your profile. Resumes are checked to fit one page and to be readable by resume scanners |
| Scheduled updates | The job feed, Gmail sync and interview prep at times you choose |

## Using it

Open your agent in `~/job-search` and talk to it:

| Say | It will |
|---|---|
| "Apply to today's jobs" | Work through the jobs that need no account, best fit first |
| "What do I need to finish myself?" | List the applications that need an account |
| "Check LinkedIn for hiring posts" | Read recent posts and save the ones that fit |
| "Make a resume for this job" | Read the posting and build a tailored version for you to approve |
| "What changed between these two resumes?" | Show the lines that differ |
| "Check my email" | Update applications from new messages |
| "I have an interview Tuesday at 2" | Save it, then write a checklist and study guide |
| "Why am I getting rejected?" | Compare the postings with what was sent |

[`app/docs/requests.md`](app/docs/requests.md) has the full list.

## Architecture

There are three parts. Your **agent** does the thinking and the browsing. The **scripts** and **database** keep the records. You see it all on the **dashboard**.

```mermaid
flowchart TD
  you(["You"])
  agent["Your AI agent"]
  browser["Your browser<br/>job forms and LinkedIn"]
  gmail["Gmail<br/>read only"]
  boards["Public job lists<br/>Greenhouse, Lever, Ashby"]
  subgraph pc["Workspace on your computer"]
    docs["Instructions<br/>AGENTS.md and docs"]
    scripts["Commands<br/>Python scripts"]
    db[("Database<br/>PostgreSQL")]
    dash["Dashboard<br/>localhost:4311"]
  end

  you -- "ask in plain words" --> agent
  agent -- "fills forms, reads posts" --> browser
  agent -- "reads messages" --> gmail
  agent -- "follows" --> docs
  agent -- "runs" --> scripts
  boards -- "new jobs" --> scripts
  scripts -- "save records" --> db
  db -- "shown on" --> dash
```

The kit contains no AI of its own and has no server behind it. That is why it works with different agents: they all read the same instructions and run the same commands.

### How the skill is organized

The agent reads only what the task needs. It starts with a short file and opens a longer one when you ask for something specific.

```mermaid
flowchart TD
  skill["SKILL.md<br/>is there a workspace yet?"]
  setup["12 setup steps"]
  agents["app/AGENTS.md<br/>the loop and the rules"]
  req["docs/requests.md<br/>what you say, what to run"]
  apply["applications.md"]
  li["linkedin.md"]
  res["resumes.md"]
  mail["gmail-sync.md"]
  int["interviews.md"]
  sched["scheduled-update.md"]

  skill -- "no" --> setup --> agents
  skill -- "yes" --> agents
  agents --> req
  req --> apply & li & res & mail & int & sched
```

| File | Its job |
|---|---|
| `SKILL.md` | Tells an agent when to use the kit, and how to download and set it up |
| `AGENTS.md` | Points agents that don't use skills to the same steps |
| `app/AGENTS.md` | The everyday instructions, copied into your workspace |
| `app/docs/` | One guide for each kind of task |

### What happens when you say "apply to jobs"

```mermaid
flowchart TD
  feed["Job feed, LinkedIn<br/>or a link you send"] --> fit{"Fits you, and<br/>not applied before?"}
  fit -- "no" --> skip["Skipped, with the reason"]
  fit -- "yes" --> route{"What does<br/>the form need?"}
  route -- "an account, a CAPTCHA<br/>or an assessment" --> lead["Account Needed list<br/>for you to finish"]
  route -- "nothing" --> resume["Pick or tailor<br/>an approved resume"]
  resume --> fill["Fill in the form from your<br/>profile and approved answers"]
  fill --> mode{"apply_mode"}
  mode -- "review" --> you["You check it<br/>and submit"]
  mode -- "submit" --> sent["The agent submits"]
  you --> record["Recorded with the<br/>exact resume sent"]
  sent --> record
  record --> gmail["Gmail replies<br/>update the status"]
```

The apply link gives the first answer about accounts. Known sites are sorted at once, and an unfamiliar one stays "unknown" until the agent opens the form.

### How updates arrive

| Source | How it works | Needs the agent? |
|---|---|---|
| **Job feed** | A script reads the public job lists of 648 companies, keeps the ones that match your settings and scores them. It also marks jobs that have closed. | No |
| **Gmail** | A script gives the agent the searches to run. The agent reads the messages and writes one line for each. The script checks those lines, matches them to applications and updates the status. | Yes |
| **LinkedIn** | The agent reads posts in your browser and saves the ones that fit. | Yes |
| **You** | You tell the agent, or tick off a prep step on the dashboard. | Sometimes |

Running an update twice is safe. Messages, jobs and applications that are already saved are matched instead of added again. If a Gmail sync fails partway, the next one reads the same period again.

On a Mac, `schedule.py` uses the system scheduler. On Linux it prints the lines to add to `cron`. If your agent has its own scheduler, it can run [`app/docs/scheduled-update.md`](app/docs/scheduled-update.md) directly.

### The database

One PostgreSQL database holds everything. These are the main tables:

```mermaid
erDiagram
  companies ||--o{ job_postings : "lists"
  companies ||--o{ applications : "receives"
  job_postings |o--o{ applications : "leads to"
  resume_iterations ||--o{ resume_versions : "has"
  resume_versions ||--o{ resume_files : "stores"
  resume_versions |o--o{ applications : "sent with"
  applications ||--o{ application_events : "history"
  applications ||--o{ interviews : "has"
  applications ||--o| rejection_reviews : "explained by"
  gmail_messages }o--o| applications : "updates"
```

Leads, outreach, approved answers, follow-ups, assessments and offers have their own tables.

A few rules are enforced by the database itself, so an agent can't skip them by mistake:

- **History can't be rewritten.** Application events can be added, never edited or deleted. A correction is a new event.
- **The queue refuses an unapproved resume.** An item in the application queue can't move forward with one.
- **Facts need a source.** Nothing can be marked verified without saying where it came from.
- **Access is split.** One role changes the structure, one writes records and one only reads. The dashboard uses the read-only role, plus two small functions for ticking off a prep step and marking a phone call.

### The dashboard

A Next.js app that reads the database on the server, so no database password reaches the browser.

| Menu | Pages |
|---|---|
| Apply | Overview, Job Feed, Application Queue, Applications |
| Leads | Account Needed, LinkedIn Leads, Easy Apply, Phone Leads |
| Resumes | Resume Versions, Candidate Profile |
| Review | Insights, Interview Study Guide, Analytics |
| Setup | Integrations, Settings |

Overview changes with your week. An upcoming interview goes to the top with its checklist. After it come overdue results, tests to answer, applications ready to send and leads to finish.

### The commands

You never need to run these. They are here so you can see what the agent uses.

| Script | What it does |
|---|---|
| `cw.py` | The main command: jobs to apply to, leads, applications, resumes, interviews, outreach and reports |
| `job_discovery.py` | Refreshes the job feed |
| `assess.py` | Lists new jobs to read and saves how well each one fits |
| `resume.py` | Builds resume and cover letter PDFs |
| `gmail_sync.py` | Starts, checks and saves a Gmail sync |
| `load_*.py` | Save LinkedIn leads, Easy Apply jobs, phone leads, outreach and rejection reviews |
| `settings.py` | Loads your settings, profile and approved answers |
| `schedule.py` | Sets up timed updates |
| `workspace.py` | Starts, stops and backs up the workspace |
| `setup.py`, `migrate.py` | Install the workspace and create its tables |

The scripts use Python's standard library, so there are no Python packages to install.

### Folder map

```
job-search-kit/
├── SKILL.md              install steps for the agent
├── AGENTS.md             the same entry point for other agents
├── README.md
├── docs/images/          screenshots for this page
└── app/                  copied to ~/job-search during setup
    ├── AGENTS.md         everyday instructions
    ├── config/           example settings and the company list
    ├── docs/             a guide for each task
    ├── scripts/          the commands
    ├── supabase/         database tables, roles and rules
    ├── tests/            security checks
    ├── web/              the dashboard
    └── .github/          optional checks for cloud mode
```

After setup, your workspace also has `config/settings.json`, `config/profile.json`, `resumes/` and `data/`. Those are yours, and Git ignores them.

[`app/docs/architecture.md`](app/docs/architecture.md) covers how to change things.

## Settings

Your agent writes these for you. Ask it to change any of them.

| Setting | What it controls |
|---|---|
| `titles` | The job titles to look for |
| `search` | Words to avoid, places, the most years a job can ask for and how old a posting can be |
| `work_modes` | Remote, hybrid or on-site |
| `apply_mode` | Whether the agent stops before submit |
| `timezone` | Your time zone, for interviews and schedules |
| `agent_command` | The command that runs your agent on a schedule |

[`settings.example.json`](app/config/settings.example.json) and [`profile.example.json`](app/config/profile.example.json) show the full format.

## Your information

**What stays on your computer.** Your profile, resumes, applications and database live in your workspace folder. The database and dashboard accept connections only from your computer. The kit has no tracking.

**What your agent's provider sees.** Your agent reads your resume, emails and job details to do its work, so its provider's privacy terms apply to those.

**What is kept from Gmail.** Message details, a short preview and brief quotes that show the status. Whole emails are not stored.

**What only you do.** Your agent is told never to type passwords, create accounts, pass CAPTCHAs, take assessments or sign legal agreements. It asks before it sends a message or an email.

These last rules are instructions your agent follows. How strictly it does depends on the agent, so watch the first few applications.

## Limits

- **Testing.** Setup, the dashboard and the commands have been tested on a Mac with made-up data. Linux should work but hasn't been tested. Windows needs WSL.
- **LinkedIn** restricts automated tools and can limit accounts that use them. This part is optional.
- **Some sites** block automated browsers. Those jobs become leads.
- **Schedules** run only while your computer is awake.
- **Your agent's usage.** The kit uses free software, but your agent's subscription or usage is separate.
- **Phone access** needs the optional [cloud mode](app/docs/cloud.md), which puts the dashboard online behind a password. Those steps haven't been tested from a clean start.

## Troubleshooting

| Problem | Try |
|---|---|
| The dashboard doesn't open | Ask your agent to run `python3 scripts/workspace.py start` |
| Something is missing during setup | `python3 scripts/setup.py check` lists it. The setup commands are safe to run again |
| The job feed is empty | Your settings may be narrow. Ask for more titles, more years or older postings |
| An email landed on the wrong application | Tell your agent. It adds a correction and keeps the history |
| You want a copy of everything | `python3 scripts/workspace.py backup` saves the database. Copy `config/` and `resumes/` too |
