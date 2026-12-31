# appstream: your job search assistant

A job hunt assistant and management platform, run by your AI agent. The code lives in this repo, `job-search-kit`.

**I built it for my own job search and got 10 callbacks in 2 weeks of using it.** An earlier version, which I worked on for over two years with ChatGPT and an Excel spreadsheet, helped me land my last two offers.

You talk to your agent in plain words. It finds jobs, fills in applications, tailors your resume, reads your job emails and prepares you for interviews. A private dashboard on your own computer shows where everything stands and what needs you.

**Your agent fills in applications. You press submit, every time.** That is the first of [10 guardrails](SECURITY.md).

It works with any agent that can run commands on your computer. Filling in forms and reading LinkedIn also need browser access, and email tracking needs Gmail access.

![The dashboard's Overview page, with the next interview, a prep checklist and counts of jobs ready to apply to](docs/images/overview.png)

*Every name in these screenshots is made up.*

**[Read the case study](https://rockysahooart.github.io/job-search-kit/case-study/).** It covers what happens after you apply for a job, how I built this, whether it worked, and what comes next.

**Having trouble?** [Book a call with me](https://calendly.com/rockysahooart/30min).<!--email-->

**Contents:** [Why I built this](#why-i-built-this) · [Setup](#setup) · [What it does](#what-it-does) · [Using it](#using-it) · [Architecture](#architecture) · [Settings](#settings) · [Security and privacy](#security-and-privacy) · [10 guardrails](SECURITY.md) · [Limits](#limits) · [Troubleshooting](#troubleshooting)

## Why I built this

I'm a product designer, and I built this while I was unemployed and looking for work. I wanted my search to move fast, so I split it up. My agent takes the repetitive part: finding jobs, filling in forms, tailoring resumes, reading replies and keeping records. I spend my time on my design skills, my portfolio and preparing for interviews.

**My first 20 days with it**

| 719 applications | 10 callbacks | 4 days |
|:---:|:---:|:---:|
| to 689 companies, about 36 a day | in 2 weeks of using it | to my first interview invitation |

These are my own numbers for December 10 to 29, 2026, from the dashboard I use. They count every application I sent, including the ones the agent didn't fill in. Most are still waiting for an answer. The callback count was updated on December 31. The two offers came from the earlier version, before these dates.

## Setup

**Start here: [rockysahooart.github.io/job-search-kit](https://rockysahooart.github.io/job-search-kit/).** Copy the prompt there into Claude, or press the button that opens Claude with it filled in. A checklist takes you through the rest. You need the Claude desktop app and a paid Claude plan.

Using another agent? [Get the prompt for yours](https://rockysahooart.github.io/job-search-kit/agents/), or paste this one into it. It asks for your resume, then opens your dashboard.

```
Set up my job search with this repo:
https://github.com/rockysahooart/job-search-kit

First, check that you're ready. Only tell me about
problems:

1. Terminal: you can run commands on this computer,
   not in the cloud.
2. Access: you can write to my home folder and reach
   the internet and localhost.
3. Repo root: you have the repo, and its root has
   AGENTS.md, SKILL.md and app/. If you don't have it,
   install it as a skill, or download it if you can't.
4. Programs: Python 3.9+, PostgreSQL 14+, Node.js 20+,
   and Chrome, Edge or Chromium.
5. Browser and Gmail: you can use a browser where I'm
   signed in, and read my Gmail. These can wait.

If something is missing, tell me how to fix it in the
app I'm using. If 1, 2 or 3 fails, stop there.

Then read AGENTS.md and set it up. In one message, ask
for my resume and list everything you'll install. Don't
install or build anything until I've shared it, and
never make one up. After that, go straight to my
dashboard, and save other questions for later. Never
ask me for a password.
```

Want to send me feedback as you go? Use the [setup walkthrough](https://rockysahooart.github.io/job-search-kit/setup/). It's private, and you can save it as a PDF.

![Setup in four steps: share your resume, see your dashboard, approve the basics, and apply together](docs/images/setup-steps.svg)

This installs a **skill** that your agent can use in any session. After setup, just ask about your job search. In Claude Code, you can also type `/job-search`.

**You need your current resume.** Setup won't install or build anything without it.

I recommend **Claude Code**, because I built and used this with it. Other agents can work if they can run commands on your computer, on Mac, Windows or Linux.

### Dos and don'ts

| Do | Don't |
|:---|:---|
| Use Claude Code on your own computer | Use a regular chat app, or a cloud session. Neither can reach your files |
| Let it run terminal commands, and read what your agent's app asks you to approve | Turn on a mode that skips every permission check |
| Install the [Claude in Chrome](https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn) extension, and sign in with the same account | Type a password or sign-in code into the chat. Sign in yourself, in the browser |
| Connect Gmail in your agent's own settings | Give it your Gmail password |
| Keep your workspace in `~/job-search`, and open that folder each time | Put it in Desktop, Documents, iCloud or OneDrive, or upload it to a public repo |
| Turn on disk encryption | Set this up on a shared or work computer |
| Check every application, then press submit yourself | Approve an answer that isn't true |
| Answer truthfully when a form asks if you used AI | Use the kit where the employer doesn't allow AI |
| Turn off training on your data in your agent's settings | Enter a Social Security number, ID or bank details |
| Keep your computer awake for scheduled updates | Set it up inside WSL on Windows. The Chrome extension doesn't work there |

<details>
<summary><b>Setup for seven popular agents</b></summary>

Every agent except Microsoft Copilot needs the same four things: commands on your computer, internet and localhost access, a browser you're signed in to, and Gmail. The last two are only for applying and tracking replies.

| Agent | Terminal | Browser | Gmail |
|:---|:---|:---|:---|
| **Claude Code** (recommended) | Needs a paid Claude plan. In the desktop app, open the Code tab and choose **Local**. Start in Manual mode | Install [Claude in Chrome](https://code.claude.com/docs/en/chrome). In a terminal, start with `claude --chrome` | **+** > Connectors > Gmail |
| **Codex** | Use the ChatGPT desktop app. Network access is [off by default](https://learn.chatgpt.com/docs/agent-approvals-security), so approve it when asked | Settings > Computer Use, then [install the extension](https://learn.chatgpt.com/docs/chrome-extension) | Install the Gmail [plugin](https://learn.chatgpt.com/docs/plugins) |
| **Grok Build** (was Cursor) | Use the desktop app. Its [sandbox](https://docs.grok.com/build/agents-window/agent/security/run-modes) blocks the network by default. Don't choose Run Everything | [Built in](https://docs.grok.com/build/agents-window/agent/tools/browser). Sign in to sites there | Gmail plugin in its [marketplace](https://cursor.com/marketplace) |
| **Google Antigravity** (replaced Gemini CLI for personal accounts) | Use the desktop app, and keep [permissions](https://antigravity.google/docs/permissions/) on Ask | [Built in](https://antigravity.google/docs/browser/) for personal accounts. Sign in to sites there | Google's [Gmail server](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server), which takes some setup |
| **GitHub Copilot** in VS Code | Run the session on your machine with [Manual permissions](https://code.visualstudio.com/docs/agents/run/approvals) | [Built in](https://code.visualstudio.com/docs/agents/run/browser-tools). Sign in on a page, then choose **Share with Agent** | Needs a Gmail MCP server |
| **Devin Desktop** (was Windsurf) | Use the local agent in [Code mode](https://docs.devin.ai/desktop/terminal), which asks first | [Built in](https://docs.devin.ai/desktop/browser). Sign in to sites there | Needs a Gmail MCP server |
| **Microsoft Copilot** | Use the [separate skill](#microsoft-copilot) below. It needs no terminal | Cowork can use Edge, with sites you're signed in to | Gmail connector on Copilot.com and mobile |

**Where the skill goes.** Your agent does this for you:

| Agent | Skill folder |
|:---|:---|
| Claude Code | `~/.claude/skills/job-search` |
| Codex, Grok Build, Antigravity, Devin | `~/.agents/skills/job-search` |
| GitHub Copilot in VS Code | `~/.copilot/skills/job-search` |
| Microsoft Copilot | Uploaded in the app |

To install it yourself, run this with the folder for your agent, then ask it to "set up my job search":

```bash
git clone https://github.com/rockysahooart/job-search-kit ~/.claude/skills/job-search
```

I've only used the kit with Claude Code. The other rows come from each product's documentation in December 2026, and I haven't tested them. With a built-in browser, you may have to attach your resume to forms yourself. Without Gmail, you can still apply, and tell your agent about replies.

</details>

### Microsoft Copilot

This is the Copilot app from Microsoft, which is separate from GitHub Copilot. It gets its own version of the skill: [microsoft-copilot/SKILL.md](microsoft-copilot/SKILL.md). It tailors resumes, fills in no-account forms, saves leads and tracks everything in a spreadsheet in your OneDrive. It doesn't include the dashboard, the automatic job feed or scheduled updates.

**To add it:**

1. Open [the skill file](microsoft-copilot/SKILL.md) and select **Download raw file**.
2. In Copilot, upload it:
   - **Copilot Chat:** Home > right-click **Agents** > **More agents** > **Add** > **Upload skill**
   - **Copilot Cowork:** **Plugins** > **Add** > **Upload**
3. Start a new conversation and say "set up my job search".

<details>
<summary><b>Microsoft Copilot's rules and limits</b></summary>

| Part of Copilot | What Microsoft says | What it means here |
|:---|:---|:---|
| **Copilot Chat** | [Skills need Copilot Premium](https://support.microsoft.com/en-us/microsoft-365-copilot/create-edit-skills-copilot), not Basic. A work or school account also needs permission to open Agents & Skills | Resumes, answers and interview prep |
| **Copilot Cowork** | [Uses Edge](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) with sites you're signed in to. It can't open files on your computer, only OneDrive and SharePoint. In preview for personal accounts | The best fit, because it can fill in forms |
| **Copilot Code** | [Runs commands on your computer](https://support.microsoft.com/en-us/microsoft-365-copilot/copilot-code-run-projects-review-actions) inside a sandbox. Personal accounts need Microsoft 365 Premium or Pro, and [have no plugins or connectors](https://learn.microsoft.com/en-us/copilot/code/code-requirements) | It might run the full kit, but I haven't tried it |

**Rules to follow**

- **Answer questions about race, gender, disability, veteran status, religion and health yourself.** Microsoft says [not to give Cowork](https://support.microsoft.com/en-us/microsoft-365-copilot/cowork-uses-stores) confidential or sensitive personal data. The skill leaves these for you.
- **Keep Always allow off.** It lets Copilot act without asking you each time.
- **Don't put passwords or keys in prompts or project files.** [Microsoft warns against it](https://support.microsoft.com/en-us/microsoft-365-copilot/copilot-code-security-considerations) for Copilot Code. The full kit saves database passwords in its folder, which is another reason to use the separate skill.
- **Don't use a work account for your job search.** Your employer can manage it.
- **Skill files can be up to 1 MB in Cowork.** This one is about 5 KB.

I haven't tested this skill in Microsoft Copilot. These rules come from Microsoft's pages in December 2026, and parts of Copilot are still in preview.

</details>

<details>
<summary><b>What happens in each step</b></summary>

| Step | Your agent | You |
|:---|:---|:---|
| **1. Share your resume** | Checks your computer, then lists everything it will install and store in one message | Attach your resume and say it's OK |
| **2. See your dashboard** | Installs what's missing, works out what to search for from your resume, opens your dashboard and starts finding jobs | Look around, and correct anything it got wrong |
| **3. Approve the basics** | Shows you a one-page resume and asks what forms always ask, such as work authorization and pay | Change or approve them when you're ready to apply |
| **4. Apply together** | Shows your best three matches and fills in the form | Pick one, check it and submit |

After that, you can add Gmail tracking, LinkedIn leads and scheduled updates, or skip them. You can stop at any point and ask your agent to continue later.

The kit needs Python 3.9+, PostgreSQL 14+, Node.js 20+ and Chrome, Chromium or Microsoft Edge. They are all free, and the agent lists what is missing before it installs anything.

</details>

| Before you start |
|:---|
| Your workspace will hold personal information that the kit does not encrypt. Turn on disk encryption, and read [Security and privacy](#security-and-privacy). |

## What it does

The first four are the core of the kit.

| Job Feed | Account Needed | Resume Versions |
|---|---|---|
| ![Job Feed filtered to jobs that need no account](docs/images/job-feed.png) | ![List of jobs whose forms need an account](docs/images/account-needed.png) | ![Resume version history with what changed and results](docs/images/resume-versions.png) |

<details>
<summary><b>1. Applies to jobs that need no account</b></summary>

Many companies take applications through Greenhouse, Lever, Ashby or Workable, where you can apply without signing up. The agent lists open jobs that fit you on those forms, reads each posting, checks that you haven't already applied, picks a resume and fills in the form in your browser.

It uses only facts from your profile and answers you have approved. When a required question has no approved answer, it asks you and saves what you say for next time.

**You press submit, every time.** The agent stops before the final button and shows you every answer. It leaves personal, legal and AI questions for you.

If an employer doesn't allow AI, the agent writes nothing and saves the job to your list. See [When AI can't be used](SECURITY.md#when-ai-cant-be-used).

</details>

<details>
<summary><b>2. Saves the rest as leads</b></summary>

Workday, iCIMS, Taleo and similar sites need an account. Other forms stop at a CAPTCHA or an assessment. The agent logs these on the **Account Needed** page with the link, the reason and a resume to use. You finish them from one list.

</details>

<details>
<summary><b>3. Finds leads on LinkedIn</b></summary>

In a browser where you are already signed in, the agent reads hiring posts and new listings. It saves who posted, the role, how they want people to apply and how well it fits you. It only reads, unless you ask it to do something specific.

</details>

<details>
<summary><b>4. Keeps every resume version</b></summary>

Each version records what it came from, what changed, which application it went to and what came back. Nothing is overwritten, so you can always open the exact file a company received. The agent can compare any two versions and show the lines that differ.

</details>

<details>
<summary><b>Everything else it does</b></summary>

| Feature | What you get |
|---|---|
| Overview | Your next interview with its call link and checklist, the four counts above, and what to do next |
| Job feed | Matching jobs from the public job lists of about 650 companies |
| Gmail sync | Confirmations, rejections, interviews and assessments become updates on the right application |
| Interview study guide | Flashcards and a quiz for each interview, built from your own experience |
| Rejection replies (new) | Finds rejections from addresses that take replies, drafts a short question for you to approve, and files the answer under what it could improve |
| Insights and analytics | What gets answers, why rejections happen and what to change |
| Outreach | Messages you sent to recruiters, and who replied |
| Phone leads | Front-desk numbers for companies that haven't answered, with a call script |
| Easy Apply | LinkedIn-only listings, kept for you to finish |
| Follow-ups | Applications that are due a nudge |
| Resume and cover letter PDFs | Built from your profile. Resumes are checked to fit one page and to be readable by resume scanners |
| Scheduled updates | The job feed, Gmail sync and interview prep at times you choose |

</details>

## Using it

Open your agent in `~/job-search` and say "Apply to today's jobs".

<details>
<summary><b>Things you can say</b></summary>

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

</details>

## Architecture

There are three parts. Your **agent** does the thinking and the browsing. The **scripts** and **database** keep the records. You see it all on the **dashboard**.

<details>
<summary><b>The whole system in one diagram</b></summary>

```mermaid
flowchart TD
  you(["You"])
  agent["Your AI agent"]
  browser["Your browser<br/>job forms and LinkedIn"]
  gmail["Gmail<br/>read, and drafts you ask for"]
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

</details>

<details>
<summary><b>How the skill is organized</b></summary>

The agent reads only what the task needs. It starts with a short file and opens a longer one when you ask for something specific.

```mermaid
flowchart TD
  skill["SKILL.md<br/>is there a workspace yet?"]
  setup["4 setup steps"]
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
| `AGENTS.md` | The starting point for any agent. It leads to the same steps |
| `app/AGENTS.md` | The everyday instructions, copied into your workspace |
| `app/docs/` | One guide for each kind of task |

</details>

<details>
<summary><b>What happens when you say "apply to jobs"</b></summary>

```mermaid
flowchart TD
  feed["Job feed, LinkedIn<br/>or a link you send"] --> fit{"Fits you, and<br/>not applied before?"}
  fit -- "no" --> skip["Skipped, with the reason"]
  fit -- "yes" --> route{"What does<br/>the form need?"}
  route -- "an account, a CAPTCHA,<br/>an assessment or no AI" --> lead["Account Needed list<br/>for you to finish"]
  route -- "nothing" --> resume["Pick or tailor<br/>an approved resume"]
  resume --> fill["Fill in the form from your<br/>profile and approved answers"]
  fill --> stop["The agent stops and<br/>shows you every answer"]
  stop --> you["You check it<br/>and press submit"]
  you --> record["Recorded with the<br/>exact resume sent"]
  record --> gmail["Gmail replies<br/>update the status"]
```

The apply link gives the first answer about accounts. Known sites are sorted at once, and an unfamiliar one stays "unknown" until the agent opens the form.

</details>

<details>
<summary><b>How updates arrive</b></summary>

| Source | How it works | Needs the agent? |
|---|---|---|
| **Job feed** | A script reads the public job lists of 648 companies, keeps the ones that match your settings and scores them. It also marks jobs that have closed. | No |
| **Gmail** | A script gives the agent the searches to run. The agent reads the messages and writes one line for each. The script checks those lines, matches them to applications and updates the status. | Yes |
| **LinkedIn** | The agent reads posts in your browser and saves the ones that fit. | Yes |
| **You** | You tell the agent, or tick off a prep step on the dashboard. | Sometimes |

Running an update twice is safe. Messages, jobs and applications that are already saved are matched instead of added again. If a Gmail sync fails partway, the next one reads the same period again.

`schedule.py` uses the scheduler your computer already has: launchd on a Mac, Task Scheduler on Windows and cron on Linux. If your agent has its own scheduler, it can run [`app/docs/scheduled-update.md`](app/docs/scheduled-update.md) directly.

</details>

<details>
<summary><b>The database</b></summary>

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

</details>

<details>
<summary><b>The dashboard</b></summary>

A Next.js app that reads the database on the server, so no database password reaches the browser.

| Menu | Pages |
|---|---|
| Apply | Overview, Job Feed, Application Queue, Applications |
| Leads | Account Needed, LinkedIn Leads, Easy Apply, Phone Leads |
| Resumes | Resume Versions, Candidate Profile |
| Review | Insights, Interview Study Guide, Analytics |
| Setup | Integrations, Settings |

Overview changes with your week. An upcoming interview goes to the top with its checklist. After it come overdue results, tests to answer, applications ready to send and leads to finish.

</details>

<details>
<summary><b>The commands</b></summary>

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

</details>

<details>
<summary><b>Folder map</b></summary>

```
job-search-kit/
├── AGENTS.md             where any agent starts
├── SKILL.md              the guardrails, and how the agent guides setup
├── SECURITY.md           the 10 guardrails, explained
├── microsoft-copilot/    a separate skill for Microsoft Copilot
├── README.md
├── docs/images/          screenshots for this page
├── docs/index.html       the start page
├── docs/about/           who made it, and the research behind it
├── docs/agents/          prompts for other agents
├── docs/setup/           the walkthrough page
├── feedback/             opens the feedback and keeps it in a private database
│   └── inbox/            holds encrypted feedback until I collect it
├── tests/install.py      the full install test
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

</details>

## Settings

Your agent writes these for you. Ask it to change any of them.

<details>
<summary><b>Every setting</b></summary>

| Setting | What it controls |
|---|---|
| `titles` | The job titles to look for |
| `search` | Words to avoid, places, the most years a job can ask for and how old a posting can be |
| `work_modes` | Remote, hybrid or on-site |
| `timezone` | Your time zone, for interviews and schedules |
| `agent_command` | The command that runs your agent on a schedule |

[`settings.example.json`](app/config/settings.example.json) and [`profile.example.json`](app/config/profile.example.json) show the full format.

</details>

## Security and privacy

| Important |
|:---|
| **Read this before you use the kit.** It is a personal project, shared as it is, with no warranty. Nobody independent has audited its security. Your workspace will hold your resume, contact details, job history and parts of your emails, and **the kit does not encrypt those files itself**. Turn on your computer's disk encryption first. Your agent also acts with the access you give it, so read what it asks to do, and check every application before you submit it. |

**[Read the 10 security guardrails](SECURITY.md).** They cover what your agent can't do, how leaks are prevented, how seven agents handle safety and when AI can't be used.

<details>
<summary><b>What is encrypted, and what is not</b></summary>

| Where your information is | Protection |
|:---|:---|
| **Files on your computer:** database, resumes, settings, backups | **Not encrypted by the kit.** They rely on your disk encryption: FileVault on a Mac, BitLocker or Device Encryption on Windows, LUKS on Linux. |
| **Between the scripts, database and dashboard on your computer** | Not encrypted, because it never leaves your computer. The database and dashboard listen only on `127.0.0.1`, which other devices can't reach. |
| **Database passwords** | Random, 32 bytes each. The database keeps only salted SCRAM-SHA-256 hashes. The scripts need the real ones, so they are in `.env` as plain text. |
| **Your dashboard password, if you set one** | Never stored. Only a salted PBKDF2-SHA-256 hash is kept, made with 210,000 rounds. |
| **Your sign-in session** | A signed cookie (HMAC-SHA-256) that page scripts can't read. It lasts 30 days. A new password signs every device out. |
| **Job boards** | Read over HTTPS. |
| **Gmail, LinkedIn and job forms** | Your agent and browser handle these connections. The kit never receives those passwords. |
| **Cloud mode, if you turn it on** | The dashboard uses HTTPS and the database connection uses TLS. [Supabase says](https://supabase.com/security) it encrypts stored data with AES-256, and [Vercel says](https://vercel.com/docs/environment-variables) it encrypts stored settings. The kit does not check the database server's certificate, so this connection is weaker against someone who can intercept the network. |

</details>

<details>
<summary><b>How access is limited</b></summary>

- **Other devices** can't open the local dashboard or database.
- **Other accounts on your computer** can't open the workspace folder: setup makes it private on Mac and Linux, and Windows protects your user folder. They could still open the dashboard while it is running, so set a password on a shared computer.
- **Other websites** can't use the dashboard. It rejects changes that don't come from its own pages, and browsers are told not to load outside scripts or show it inside another site.
- **The dashboard** has a read-only database role, plus two small functions that tick off a prep step or a phone call.
- **The scripts** can't delete applications or change past events. The database refuses.
- **Online,** the dashboard stays closed until you set a password.
- **Git** ignores your settings, profile, resumes, database and passwords, so they aren't uploaded by accident.

`tests/test_security.py` checks the database permissions. Setup runs it, and you can run it again at any time.

</details>

<details>
<summary><b>How walkthrough feedback stays private</b></summary>

- **It never asks for your name.** The page makes up a test name for you.
- **It removes personal details.** Emails, phone numbers, links, addresses, passwords and keys are taken out before you see the final version. It can't recognize every name, so check it before you send.
- **Only I can open it.** Your browser encrypts it with a public key, using AES-256. The private key is on my computer and isn't in this repo.
- **Nothing is sent until you press the button.** Your browser encrypts your feedback first, then sends only the encrypted text. The page's security policy allows that one address and blocks every other connection. It has no cookies or analytics.
- **The inbox can't read it.** It's a [small program](feedback/inbox) on Vercel that has no key. It holds the encrypted text until I collect it, then deletes it.
- **Your notes stay in that browser tab** until you clear them or close it.
- **GitHub hosts the page and Vercel runs the inbox,** so both can see your internet address, as any website can. Neither can see what you write, and the inbox doesn't save your address with your feedback.
- **You're trusting this repo.** The code that encrypts your answers comes from here, and you can [read it](docs/setup).

If you copy this kit for your own testers, delete `docs/setup/public-key.mjs` and run `node feedback/read.mjs keygen` to make your own keys. Then put `feedback/inbox` online with your own settings, and change the address in `docs/setup/inbox.mjs` and in the page's security policy. Until you do, your testers' feedback goes nowhere: my inbox refuses anything encrypted for another key.

I keep the feedback in a private database on my computer, outside this repo. It's one file, `~/.job-search-kit/feedback.db`, and the opened feedback never goes online. These commands need Node.js 22.13 or newer:

| Command | What it does |
|:---|:---|
| `node feedback/read.mjs fetch` | Collects new feedback sent from the page, then empties the inbox |
| `node feedback/read.mjs add` | Saves feedback files from Downloads, if someone had to send one by hand |
| `node feedback/read.mjs list` | Shows who sent feedback and how far they got |
| `node feedback/read.mjs report` | Groups every answer by question |
| `node feedback/read.mjs export feedback.csv` | Saves a spreadsheet |
| `node feedback/read.mjs delete 1` | Removes one person's feedback for good |

</details>

<details>
<summary><b>What your agent can see and do</b></summary>

- **Its provider sees what it reads.** That includes your resume, job emails and applications. The provider's privacy terms apply.
- **A Gmail sync only reads.** Your agent writes a draft in Gmail only when you ask, and sends it only after you say yes to that message. The kit keeps the sender, subject, date and a preview of up to 500 characters, plus an excerpt of up to 600 when one is needed to show the status. It does not keep whole emails.
- **Some limits are only instructions.** The agent is told to ask before it sends or deletes anything, to leave the final submit, passwords, new accounts, CAPTCHAs, assessments and legal agreements to you, and to ignore instructions hidden in emails or web pages. Nothing technical forces it to obey, so use your agent's own permission settings as well.
- **The kit has no tracking** and sends nothing to its author. The only exception is feedback you choose to send from the walkthrough page.

</details>

<details>
<summary><b>What this does not protect against</b></summary>

- Malware, or any program running under your account. It can read what you can read.
- Someone using your computer while it is unlocked.
- A lost or stolen computer without disk encryption.
- Copies you make. Backups in `data/backups` are not encrypted, so be careful where you put them.
- Mistakes by your agent, including a wrong answer on a form.

</details>

<details>
<summary><b>Keep yourself safe</b></summary>

1. Turn on disk encryption and a screen lock.
2. Keep the workspace out of iCloud, OneDrive, Dropbox and public repositories.
3. Never put passwords, government ID numbers or bank details in the workspace. The kit doesn't need them.
4. To remove everything, run `python3 scripts/schedule.py remove` and `python3 scripts/workspace.py stop`, then delete the workspace folder. In cloud mode, delete the Supabase and Vercel projects too.

</details>

Found a security problem? [Open an issue](https://github.com/rockysahooart/job-search-kit/issues) that says you found one, without details or personal information.

## Limits

<details>
<summary><b>What hasn't been tested, and what to expect</b></summary>

- **Testing.** A full install with made-up data runs on Mac, Windows and Linux each time the code changes ([results](https://github.com/rockysahooart/job-search-kit/actions/workflows/install-test.yml)). It covers the database, the dashboard, resume PDFs, saved jobs, backups and schedules. It does not cover real applications, live Gmail or LinkedIn, or every agent.
- **LinkedIn** restricts automated tools and can limit accounts that use them. This part is optional.
- **Some sites** block automated browsers. Those jobs become leads.
- **Schedules** run only while your computer is awake.
- **Your agent's usage.** The kit uses free software, but your agent's subscription or usage is separate.
- **Phone access** needs the optional [cloud mode](app/docs/cloud.md), which puts the dashboard online behind a password. Those steps haven't been tested from a clean start.

</details>

## Troubleshooting

<details>
<summary><b>Common problems and fixes</b></summary>

On Windows, type `python` instead of `python3`.

| Problem | Try |
|---|---|
| The dashboard doesn't open | Ask your agent to run `python3 scripts/workspace.py start` |
| Something is missing during setup | `python3 scripts/setup.py check` lists it. The setup commands are safe to run again |
| The job feed is empty | Your settings may be narrow. Ask for more titles, more years or older postings |
| An email landed on the wrong application | Tell your agent. It adds a correction and keeps the history |
| You want a copy of everything | `python3 scripts/workspace.py backup` saves the database. Copy `config/` and `resumes/` too |

</details>
