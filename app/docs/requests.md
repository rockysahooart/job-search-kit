# What the user says, and what to run

All commands run from the workspace folder. `cw.py` is `python3 scripts/cw.py`.

## Applying

| The user says | Do this |
|---|---|
| "Apply to jobs" | `docs/applications.md`, starting with `cw.py to-apply` |
| "Find new jobs" | `python3 scripts/job_discovery.py run`, then `assess.py candidates` |
| "Here's a job" (link, text or screenshot) | Find the original posting, `cw.py posting`, `cw.py check`, read it, then apply or log a lead |
| "What do I need to finish myself?" | `cw.py leads` |
| "I finished that one" | `cw.py record`, then `cw.py lead-done <id> applied` |
| "Have I applied to X?" | `cw.py check "X"` |
| "I applied to X" | `cw.py record --company X --role R --resume <label>` |

## Leads

| The user says | Do this |
|---|---|
| "Check LinkedIn" | `docs/linkedin.md` |
| "Find front-desk numbers" | Look up published office numbers for companies with no reply, then `scripts/load_phone_leads.py`. The format is at the top of the script |
| "Message this person" | Draft it, show it, send only after approval, then `cw.py outreach log` |
| "Import the messages I already sent" | `scripts/load_outreach.py FILE.csv` |

## Resumes

| The user says | Do this |
|---|---|
| "Make a resume for this job" | `docs/resumes.md` |
| "What changed between these?" | `cw.py resume-diff A B` |
| "Which resume works best?" | `cw.py resume-log` and `cw.py strategy` |
| "I approve it" | `cw.py approve-resume <code> --note "<their words>"` |

## Tracking

| The user says | Do this |
|---|---|
| "Update everything" | `docs/scheduled-update.md` |
| "Check my email" | `docs/gmail-sync.md` |
| "I have an interview" | `docs/interviews.md` |
| "Who should I follow up with?" | `cw.py followups` |
| "Why am I getting rejected?" | "Rejections" below, then the Analytics page |
| "Which rejections can I reply to?" or "Ask them why" | `docs/rejection-replies.md` |
| "What should I improve?" | `rejection_replies.py summary`, then the Insights page |
| "How was my week?" | `cw.py weekly` |
| "What's in the pipeline?" | `cw.py pipeline` |

## Rejections

The dashboard shows why applications were turned down, from two files the agent writes:

- `data/private/rejection-wording.jsonl`: one line per rejection email, with `application_id` or `message_id`, `company`, `received_at`, `wording_category` and a short `quote`
- `data/private/rejection-postings.jsonl`: one line per posting compared with what was sent, with `application_id`, `years_required`, `primary_factor`, `evidence` and `reframe`

Then run `python3 scripts/load_rejection_reviews.py`. `wording_category` is one of `qualifications_mismatch`, `reviewed_everything`, `generic_other_candidates`, `high_volume`, `role_closed_or_filled`, `location_or_eligibility`, `experience_level`, `other`. `primary_factor` is one of `years_or_level_gap`, `knockout_question`, `skills_keyword_gap`, `title_function_mismatch`, `domain_mismatch`, `portfolio_stage`, `location_or_onsite`, `salary_answer`, `unclear`.

An email's stated reason is often a form letter. Compare the posting with what was sent before naming a cause, and use `unclear` when it is.

## Duplicates

```bash
python3 scripts/cw.py sql "select career.merge_application(<duplicate id>, <id to keep>, 'why')" --write
```

Merge only when the company and the role are the same.
