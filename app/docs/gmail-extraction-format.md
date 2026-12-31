# Gmail extraction format (JSONL)

The agent reading Gmail writes **one JSON object per line, one line per message** to `data/gmail/inbox/run-<run id>-<part>.jsonl` (gitignored). `scripts/gmail_sync.py ingest` normalizes, classifies what is left unclassified, checks verification, and upserts.

A sync only reads. Never send, reply, draft, label, archive, trash or mark anything.

## Fields

| field | required | notes |
|---|---|---|
| `message_id` | yes | Gmail message id (hex), e.g. `19b2f0c4a7d31e55` |
| `thread_id` | yes | Gmail thread id |
| `date` | yes | message `date` exactly as Gmail returns it (ISO, e.g. `2027-01-12T15:04:05Z`) |
| `from` | yes | `Display Name <address>` of the sender |
| `subject` | yes | verbatim |
| `snippet` | yes | verbatim Gmail snippet (it is cut to 500 chars on ingest) |
| `label_ids` | no | array |
| `view_url` | no | a link that opens the message, if your tool gives one |
| `classification` | yes | one of: `application_confirmation`, `rejection`, `interview_invite`, `recruiter_screen`, `assessment`, `offer`, `status_update`, `incomplete_application`, `recruiter_outreach`, `withdrawal`, `job_alert`, `unrelated`, `needs_review` |
| `company` | when known | the hiring company (not the ATS, not a staffing agency unless the agency is the employer). Spell it as the message does. |
| `company_evidence` | with company | a verbatim quote (≤200 chars) from subject/snippet/body naming the company |
| `role` | when known | the job title exactly as written, without the requisition id |
| `role_evidence` | with role | verbatim quote (≤200 chars) naming the role |
| `req_id` | when present | requisition id, e.g. `R10442` |
| `excerpt` | when body was read | ≤600 chars, verbatim from the body, around the sentence that shows the status |
| `interview` | interview/screen | `{"type": "recruiter_screen|hiring_manager|portfolio_review|panel|technical|onsite|final|unknown", "scheduled_at": ISO or null, "scheduled_v": "verified|inferred"}` |
| `contact` | a human wrote | `{"name": ..., "email": ..., "role": "recruiter|hiring manager|coordinator"}` (skip no-reply senders) |
| `reply_to` | rejection, when present | the Reply-To address, if it isn't the sender's |
| `replies_refused` | rejection, when stated | `true` if the email says replies aren't read or the address isn't monitored |
| `confidence` | yes | 0.0–1.0, your confidence in classification + company + role together |
| `classifier` | yes | `agent:extract-v1` |

## Rules

- **Never guess.** If the company or role is not stated, leave the field out. The ingest marks it unknown. A sender such as `acme@myworkday.com` is not enough on its own: the subject, snippet or body must name the company.
- **Verification is computed, not claimed.** On ingest, `company` and `role` are `verified` only when they appear verbatim in subject, snippet or excerpt; otherwise `inferred`.
- **Only the user's own candidacy.** Job-alert digests, newsletters, "jobs you may like", marketing → `job_alert` or `unrelated` (still write the line, so reruns know the message was seen).
- **Recruiter outreach** = a recruiter or agency pitching a role the user has not applied to. If the user replied and it became a process, later messages in the thread get the stage classification.
- **Messages sent by the user** (`from` is the user's own address): skip them unless they are the only evidence of an application. Then use `status_update` and say so in `excerpt`.
- `status_update` = about an existing application but no stage change ("we are still reviewing").
- When subject + snippet are not enough to decide classification, company and role, read the body and include `excerpt`.

## Example

```json
{"message_id":"19b2f0c4a7d31e55","thread_id":"19b2f0c4a7d31e55","date":"2027-01-12T15:04:05Z","from":"Acme <acme@myworkday.com>","subject":"Job application status update","snippet":"Thank you for your interest in Acme and for applying to the R10442 Data Analyst position. ...","label_ids":["INBOX"],"classification":"rejection","company":"Acme","company_evidence":"Thank you for your interest in Acme","role":"Data Analyst","role_evidence":"applying to the R10442 Data Analyst position","req_id":"R10442","excerpt":"We have decided to move forward with other applicants.","confidence":0.97,"classifier":"agent:extract-v1"}
```
