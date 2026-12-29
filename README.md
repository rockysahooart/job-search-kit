# Job Search Kit

A job hunt assistant and management platform, run by the AI agent you already use. Your agent does the work, and a private dashboard on your computer shows you where everything stands.

It works with any agent that can run commands. Applying needs an agent that can use your browser, and email tracking needs one that can read your Gmail.

## What it does

**1. Applies to jobs that need no account.** The agent finds open jobs that fit you, picks the right resume and fills in the form in your browser. You choose whether it stops before submit or submits for you.

**2. Saves the rest as leads.** When a form needs an account, a CAPTCHA or an assessment, the agent logs it with the link, the reason and the resume to use. You finish those yourself from one list.

**3. Finds leads on LinkedIn.** In a browser where you are already signed in, the agent reads hiring posts and new listings, and notes how each person wants you to apply.

**4. Keeps every resume version.** Each version records what it came from, what changed, which companies got it and how they answered. Nothing is overwritten.

## What else is in it

- **Overview** that changes with your week: the next interview with its call link and checklist, then what to do next
- **Job feed** from the public job lists of about 650 companies
- **Gmail sync** that turns replies, rejections and interview invitations into updates. It only reads
- **Interview study guide** with flashcards and a quiz for each interview
- **Insights and analytics**: what gets answers, why rejections happen and what to change
- **Follow-ups, outreach, phone leads, Easy Apply jobs and cover letters**
- **Resume and cover letter PDFs** built from your profile and checked to fit one page
- **Scheduled updates** for the job feed, Gmail and interview prep

## Install

You need a Mac or Linux computer with Python 3.9+, PostgreSQL 14+, Node.js 20+ and Chrome. Your agent checks for these and asks before installing anything.

**Claude Code**

```bash
git clone https://github.com/rockysahooart/job-search-kit ~/.claude/skills/job-search
```

Start Claude Code and say: **set up my job search**.

**Any other agent**

```bash
git clone https://github.com/rockysahooart/job-search-kit
```

Open the folder in your agent and say: **read AGENTS.md and set up my job search**.

Have your current resume ready. Setup takes about 20 minutes. When it's done, your workspace is in `~/job-search` and your dashboard is at http://localhost:4311.

## Using it

Open your agent in `~/job-search` and talk to it:

- "Apply to today's jobs"
- "Check LinkedIn for hiring posts"
- "Make a resume for this job", with a link or a screenshot
- "What do I need to finish myself?"
- "I have an interview Tuesday at 2"
- "Why am I getting rejected?"

## What stays with you

Your agent never types passwords, creates accounts, passes CAPTCHAs, takes assessments or signs legal agreements. It asks before it sends a message or an email. It uses only facts from your profile and answers you have approved.

## Your information

Your profile, resumes, applications and database stay in your workspace folder. The dashboard opens only on your computer. Your agent reads your emails and job details to do its work, so its provider's privacy terms apply to those.

An optional cloud mode puts the dashboard online behind a password. See `app/docs/cloud.md`.

## Good to know

- The software uses free tools. Your agent's own subscription or usage is separate.
- Filling in forms takes your agent a few minutes each, and some sites block automated browsers.
- LinkedIn restricts automated tools and can limit accounts that use them. That part is optional and only reads unless you ask for more.
- Your computer needs to be awake for scheduled updates.
- It has been tested on a Mac. Linux should work, and Windows needs WSL.
