# Applying

The core loop. The agent applies where the form needs no account, and logs everything else as a lead for the user.

## Before each application

1. `python3 scripts/cw.py to-apply` lists open jobs at companies the user has not applied to, whose form needs no account, best fit first.
2. Read the whole posting: `python3 scripts/assess.py jd <id>`, or the page itself. Skip it when a hard requirement is not met. Tell the user which one.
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

`apply_mode` in `config/settings.json` decides:

| Mode | What the agent does |
|---|---|
| `review` (default) | Fills the form and stops. The user reads it and presses submit. |
| `submit` | Submits forms that need no account, using an approved resume and approved answers. |

Only the user can choose `submit`, in chat. It covers applications and nothing else: no messages, no emails, no account creation.

After a submit, look for the confirmation page, then record it at once:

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
- a question about using AI in the application, unless the user has approved an answer

Leads appear on **Account Needed** with the link and the resume to use. `cw.py leads --out leads.md` writes the list to a file. When the user finishes one, run `cw.py record`, then `cw.py lead-done <id> applied`.

A verification code sent by email during an application may be read from Gmail after checking that the sender matches the form. Never store the code.

## Application queue

For a longer or multi-step form, track it in the queue so a break loses nothing. Stages: `selected`, `duplicate_checked`, `resume_selected`, `materials_ready`, `in_browser`, `awaiting_review`, `submitted`. The database refuses a resume the user has not approved.
