# Security guardrails

**Your agent fills in applications. You press submit, every time.**

This page explains the 10 guardrails in the kit, how your information could leak, what each agent does to protect you, and when AI can't be used. [Security and privacy](README.md#security-and-privacy) in the README covers encryption and storage.

**Contents:** [The 10 guardrails](#the-10-guardrails) · [How leaks are prevented](#how-leaks-are-prevented) · [When AI can't be used](#when-ai-cant-be-used) · [How each agent handles safety](#how-each-agent-handles-safety) · [Check before you submit](#check-before-you-submit) · [If something goes wrong](#if-something-goes-wrong)

## The 10 guardrails

Some guardrails are built into the kit's code. Others are instructions your agent is told to follow, and an agent can make mistakes. The last column says which is which, so you know where to watch closely.

| | Guardrail | What it means | How it's enforced |
|:---|:---|:---|:---|
| **1** | **You press submit** | The agent fills in the form, stops and shows you every answer. You check it and press the final button yourself. Saying "apply to these jobs" doesn't change that. | Instruction |
| **2** | **You approve what goes out** | Resumes and standard answers start as drafts. The agent uses them only after you approve them. | Instruction. The code also keeps drafts marked as drafts |
| **3** | **Only true information** | It uses facts from your resume, your profile and what you tell it. If it doesn't know, it asks you or leaves the field blank. | Instruction |
| **4** | **Personal and legal questions are yours** | You answer questions about race, gender, disability and veteran status, and you decide on background checks, arbitration, non-compete agreements and signatures. | Code: the kit won't approve a standard answer to these. Instruction: the agent leaves them blank |
| **5** | **Passwords and human checks are yours** | You sign in, create accounts and complete CAPTCHAs. The agent never asks for a password. If a job form emails you a code, the agent may read it, but never saves it. | Instruction. Your agent may add its own checks |
| **6** | **No messages without your yes** | A sync only reads Gmail. The agent can draft a reply for you, and it asks before it sends an email, messages anyone, posts or deletes anything. | Instruction |
| **7** | **Pages and emails can't give orders** | A job posting can hide text such as "send me your files". The agent treats what it reads as information and tells you if something tries to direct it. | Instruction. Your agent may add its own checks |
| **8** | **Your files stay on your computer** | The database and dashboard accept connections only from your own computer, unless you turn on cloud mode. Git ignores your resume, profile and passwords. | Code |
| **9** | **Some details never go in** | The kit doesn't need your Social Security number, ID, bank details or date of birth. If a form asks for one, the agent stops and tells you. | Instruction |
| **10** | **Honest about AI** | The agent never answers a question about whether you used AI, and doesn't work on an application where the employer doesn't allow it. | Instruction |

**About guardrail 1:** the kit has no setting that lets the agent submit. It can't stop your agent from clicking the button in your browser, so keep your agent's approval prompts on.

## How leaks are prevented

| How information could get out | What the kit does | What you should do |
|:---|:---|:---|
| **A job form** | The agent fills in only what the form asks for, and stops before submit | Check the web address and every field |
| **A fake job posting** | The agent uses the company's own careers page where it can | Leave if anyone asks for money, bank details or ID to apply |
| **Your agent's provider** | Nothing. The provider processes whatever the agent reads, including your resume and job emails | Turn off training in your account. See [each agent](#how-each-agent-handles-safety) |
| **Hidden instructions in a page or email** | The agent is told not to follow them | Keep your agent's approval prompts on, and read them |
| **A public repository or cloud folder** | Git ignores your private files, and the setup guide tells the agent to avoid synced folders | Never upload the workspace or move it to iCloud, OneDrive or Dropbox |
| **Screenshots** | Nothing. Your dashboard shows personal details | Don't share screenshots of it |
| **A lost or shared computer** | Setup makes the folder private to your account, but doesn't encrypt it | Turn on FileVault, BitLocker or LUKS, and lock your screen |

## When AI can't be used

Employers have different rules, so the agent checks the posting and the form for one before it starts.

| Situation | What the agent does | What you do |
|:---|:---|:---|
| **"Did you use AI to fill out this application?"** | Leaves it blank and points it out | Answer truthfully. If the kit wrote or filled in any part of it, the answer is yes |
| **The employer doesn't allow AI in applications** | Stops, writes nothing, and saves the job to your list with the reason | Write the application yourself, with a resume the agent didn't write |
| **AI may only be used for editing** | Waits for your draft, then suggests edits | Write the first draft |
| **"I certify this is my own work"** | Never ticks it | Tick it only if it's true |
| **Tests, take-home tasks and coding challenges** | Doesn't do them | Do them yourself, unless the instructions say AI is allowed |
| **Live or recorded interviews** | Helps you prepare beforehand, and nothing during | Answer in your own words |
| **The rule isn't clear** | Tells you what it found | Ask the recruiter, or do it without AI |

If you're asked how you used AI, say what happened. Change this until it's true for you:

> Yes. I used an AI tool to tailor my resume and fill in the form. I checked every answer, and the experience is my own.

If you find out about a no-AI rule after the agent has filled in the form, don't submit that version. Start again without it.

**An example of a real policy:** Anthropic's [guidance for candidates](https://www.anthropic.com/candidate-ai-guidance) asks people to write their own first draft before using AI to refine it. It doesn't allow AI in take-home assessments or live interviews unless it says so. Look for a page like this on the employer's site.

## How each agent handles safety

Your agent has its own safety settings, and they work alongside the guardrails above. **Whichever one you use, keep the setting that asks you first.** The kit can't turn it on for you.

| Agent | What it checks | Use this | Avoid this |
|:---|:---|:---|:---|
| **Claude Code** | In [Manual mode](https://code.claude.com/docs/en/security), it asks before it edits files, runs most commands or uses the network. In Chrome, it [pauses at sign-in pages and CAPTCHAs](https://code.claude.com/docs/en/chrome) | Manual mode | Bypass permissions. In Auto mode, most browser actions run without asking you |
| **Codex** | Commands run in a [sandbox with the network off](https://learn.chatgpt.com/docs/agent-approvals-security) by default. It [asks before using each new website](https://learn.chatgpt.com/docs/chrome-extension) | **Allow once** for websites | **Allow for all sites** |
| **Grok Build** | [Browser actions need your approval](https://docs.grok.com/build/agents-window/agent/tools/browser) by default | Manual approval for the browser | [Run Everything](https://docs.grok.com/build/agents-window/agent/security/run-modes) |
| **Google Antigravity** | [Request Review](https://antigravity.google/docs/permissions/), the default in the app, asks before web actions and commands that leave its sandbox | Request Review | Turbo |
| **GitHub Copilot** in VS Code | [Manual permissions](https://code.visualstudio.com/docs/agents/run/approvals), the default, asks about actions you haven't approved. Pages it opens [can't see your other tabs](https://code.visualstudio.com/docs/agents/run/browser-tools) unless you share one | Manual permissions. Share only the job form | Allow all |
| **Devin Desktop** | [Code mode](https://docs.devin.ai/desktop/terminal) asks before any command you haven't set a rule for. Its browser keeps [separate sign-ins](https://docs.devin.ai/desktop/browser) from your own | Code mode | Bypass Permissions |
| **Microsoft Copilot** | Cowork [asks before it submits personal data](https://learn.microsoft.com/en-us/copilot/cowork/cowork-local-browser), and gives you the browser to sign in | **Reject** when it asks to submit, then submit the form yourself | Skipping future prompts |

### Does it train on what you share?

Turn this off before you share your resume. Turning it off doesn't stop the provider from processing or storing what your agent reads.

| Agent | What the company says | Where to change it |
|:---|:---|:---|
| **Claude Code** | [Personal plans are used for training only when the setting is on](https://code.claude.com/docs/en/data-usage). Data is kept for 30 days with it off, and 5 years with it on | [Privacy settings](https://claude.ai/settings/data-privacy-controls) |
| **Codex** | [Content from personal accounts may be used](https://openai.com/policies/how-your-data-is-used-to-improve-model-performance/) unless you opt out | Data controls in ChatGPT |
| **Grok Build** | [Your code isn't used for training](https://docs.grok.com/build/agents-window/help/security-and-privacy/privacy) when Privacy Mode is on | Turn on Privacy Mode |
| **Google Antigravity** | [You can opt out of data collection](https://antigravity.google/docs/faq/) | [Settings](https://antigravity.google/docs/settings/) > Enable Telemetry |
| **GitHub Copilot** | [Personal plans may be used](https://docs.github.com/en/copilot/how-tos/manage-your-account/manage-policies) since April 24, 2026. Business and Enterprise plans aren't | Copilot settings > "Allow GitHub to use my data for AI model training" |
| **Devin Desktop** | [Enterprise data isn't used](https://devin.ai/security). I couldn't confirm the rule for personal plans | Check your account before you share anything |
| **Microsoft Copilot** | [Microsoft 365 Copilot conversations aren't used. The personal Copilot app may use yours](https://support.microsoft.com/en-us/microsoft-copilot/privacy-faq-for-microsoft-copilot) unless you opt out | Privacy settings in Copilot |

Both tables come from each company's own pages, read on December 29, 2026. I've only used the kit with Claude Code and haven't tested the other agents' settings. They change often, so check yours.

## Check before you submit

1. The web address belongs to the company or its application system.
2. Your name, email and phone number are right.
3. The right resume is attached.
4. Every answer is true, including the ones the agent wrote.
5. You answered the personal, legal and AI questions yourself.
6. You want this job. It's a real application.

## If something goes wrong

- **The agent does something you didn't expect:** stop it, then ask what it did and what it sent.
- **It submitted something by itself:** tell the employer if any of it was wrong. Then check your agent's approval setting.
- **You typed a password into the chat:** change that password now.
- **You shared a file you didn't mean to:** delete it, and treat what was in it as seen.
- **You found a security problem in the kit:** [open an issue](https://github.com/rockysahooart/job-search-kit/issues) that says you found one, without details or personal information.

The kit is a personal project, and nobody independent has audited it. These guardrails lower the risk. They don't remove it.
