# Interviews

When an interview is booked, Overview puts it first with the call link and a checklist. The Interview Study Guide adds flashcards and a quiz.

## Add it

The Gmail sync adds interviews found in email. For others:

```bash
python3 scripts/cw.py interview-add <application id> --at "2027-01-12 14:00" --type hiring_manager --round 1 \
  --with "Dana Example" --minutes 45 --join-url https://... --evidence "Calendar invite"
```

Times are in the user's time zone. Check the time against the invitation itself. `cw.py interviews` lists what is coming and what still needs preparation.

## Prepare for it

Read the posting, the resume that was sent (`cw.py timeline <application id>`), the company's site and recent news. Then write two files and attach them:

```bash
python3 scripts/cw.py interview-set <interview id> --prep-file prep.json --study-file study.json
```

`prep.json` is the checklist. Three to six items the user can finish:

```json
[{"when": "Tonight", "text": "Read the posting again", "href": "https://..."},
 {"when": "Before the call", "text": "Pick three examples of your own work"}]
```

`study.json` is the study guide:

```json
{
  "questions": [{"part": "Opening", "front": "Tell me about yourself.", "back": "The user's own answer"}],
  "terms": [{"term": "Cohort", "meaning": "A group that started together", "note": "Where it appears in the user's work"}],
  "choices": [{"prompt": "What did the dashboard change?", "answer": "Weekly planning", "wrong": ["Payroll", "Hiring", "Rent"], "why": "It was used every Monday."}],
  "flow": [{"term": "Alert", "does": "Arrives first", "note": "Optional"}],
  "ask": ["What would success look like in six months?"],
  "close": "One sentence to end on"
}
```

Term questions need at least four terms. Build answers from the user's real experience, and mark any gap plainly so they can decide how to answer it.

## Afterwards

Ask how it went, then `cw.py interview-set <id> --status completed --outcome "..."`. Add a new interview when the next round is booked.
