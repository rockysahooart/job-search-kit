# Applying

The core loop. The agent fills in forms that need no account, the user submits them, and everything else is logged as a lead for the user.

## Before each application

1. `python3 scripts/cw.py to-apply` lists open jobs at companies the user has not applied to, whose form needs no account, best fit first.
2. Read the whole posting: `python3 scripts/assess.py jd <id>`, or the page itself. Skip it when a hard requirement is not met. Tell the user which one. Look for a rule about AI in the posting, the form and the company's careers page (see "When AI can't be used" below).
3. `python3 scripts/cw.py check "<company>"`. One application per company unless the user says otherwise.
4. Choose the resume (`docs/resumes.md`). Reuse an approved one when it fits. Make a tailored version when the posting needs different emphasis.

## Filling the form

Open the posting in the user's browser. Fill it from three places only:

- `config/profile.json` and `config/settings.json`, for contact details, work history and skills
- approved answers: `python3 scripts/cw.py sql "select * from career.approved_answers where status = 'approved'"`
- the posting and the company's own site, for "why us" questions, written in the user's voice from true facts

If a required question has no approved answer, ask the user and save what they say with `settings.py approve`. Never guess at work authorization, salary, start date, disability, veteran status, race, gender or criminal history.

Check every field after filling it. Resume parsers often put text in the wrong place.

## Submitting

**The user presses submit, every time.** This is the kit's first guardrail, and no setting or request changes it. Older workspaces may have `apply_mode` set to `submit`. Ignore it.

1. Fill in the form and stop on the last page, before the final button.
2. Show the user the job, the resume attached, every answer, and what you left blank for them.
3. Say: "It's ready. Check it, then press submit." Leave the page open.
4. With several jobs, fill in each one in its own tab and give them one list to check.

On some forms, "Next" also submits. If you can't tell, stop there.

After the user submits, look for the confirmation page, then record it at once:

```bash
python3 scripts/cw.py record --company "Company" --role "Role" --resume <version label> --url <posting URL>
```

Add `--cover-letter-file` when a letter or written answers were sent. Without a confirmation, say so and do not record it as applied.

## When the form needs the user

Log it and move to the next job:

```bash
python3 scripts/cw.py lead <posting id> --why "Workday account"
python3 scripts/cw.py lead <posting id> --why "CAPTCHA" --other
```

`--other` is for anything that is not an account. Always a lead, never done by the agent:

- creating an account, signing in, or typing a password
- a CAPTCHA or any "prove you are human" check
- an assessment, a take-home task or a recorded interview
- an arbitration agreement, a background-check consent or another legal statement
- an application where the employer doesn't allow AI

Leads appear on **Account Needed** with the link and the resume to use. `cw.py leads --out leads.md` writes the list to a file. When the user finishes one, run `cw.py record`, then `cw.py lead-done <id> applied`.

A verification code sent by email during an application may be read from Gmail after checking that the sender matches the form. Never store the code.

## When AI can't be used

| What you find | What you do |
|---|---|
| "Did you use AI for this application?" | Leave it blank. Say what you did on this application, so the user can answer truthfully. |
| AI isn't allowed | Write and fill in nothing. `cw.py lead <posting id> --why "Employer doesn't allow AI" --other` |
| AI may only edit | Ask the user for their own draft, then suggest edits. |
| "I certify this is my own work" | Never tick it. Point it out. |
| An assessment, take-home task or coding challenge | Don't do it, unless the employer's instructions allow AI and the user asks. |
| A live or recorded interview | Help the user prepare beforehand. Nothing during. |
| The rule isn't clear | Tell the user what you found and let them decide. |

Never save an answer about using AI as a standard answer, because it is different for each application.

If you find the rule after filling in a form, stop and tell the user not to submit that version.

## Application queue

For a longer or multi-step form, track it in the queue so a break loses nothing. Stages: `selected`, `duplicate_checked`, `resume_selected`, `materials_ready`, `in_browser`, `awaiting_review`, `submitted`. The database refuses a resume the user has not approved.
