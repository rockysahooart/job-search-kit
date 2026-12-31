# Asking why you were rejected

Most rejection emails don't say why. When one comes from an address that takes replies, the user can ask. The answer goes back into their resume, portfolio and list of skills to learn.

**Nothing is sent until the user has read that exact message and said yes to it in chat.** One yes covers one message.

## Find them

1. Sync Gmail (`docs/gmail-sync.md`). For every rejection, save `reply_to` when the email has a Reply-To address, and `replies_refused: true` when the text says replies aren't read.
2. `python3 scripts/rejection_replies.py list` shows the rejections worth asking about. `--all` shows the rest and why each was left out.

| Address | What happens |
|---|---|
| A person, such as `sam@company.com` | Listed first |
| A team inbox, such as `careers@company.com` | Listed, but an answer is less likely |
| `no-reply@`, `donotreply@`, `notifications@` | Left out |
| The hiring system's own address, such as `company@myworkday.com` | Left out, unless the email has a Reply-To |
| An email that says replies aren't read | Left out |
| An address already asked in the last 90 days | Left out |

An address that looks fine can still go unread. Never look up or guess a different one.

## Write the draft

Read the rejection, the posting and the resume that was sent. Then write a reply in the user's own voice:

- Under 90 words, in the same email thread
- Thank them, name the role, and accept the decision
- Ask one question they can answer in a line. If the posting points to a likely gap, ask about that. Otherwise ask what would have made the application stronger
- Never argue, ask them to reconsider, or say anything untrue

> Hi Sam,
>
> Thank you for letting me know about the Product Designer role. I'm working on my portfolio at the moment. If you have a minute, was there one thing in my application or portfolio that would have made it stronger?
>
> Thanks for your time,
> Alex

Save it with `rejection_replies.py draft <application id> --message-file FILE`. It appears on the dashboard's Insights page, marked as not sent.

## Send it

1. Show the user the address, the subject and the full text.
2. If they ask for it in Gmail, put it in their Drafts folder as a reply in that thread. If your Gmail tool can't make drafts, they can copy it from the dashboard.
3. Send only after a yes for that message, or let the user send it themselves.
4. Right after it goes out, run `rejection_replies.py sent <application id>`. Add `--message-file` if the words changed.

If they don't want to ask, use `skip <application id> --why "..."` or `discard <application id>`.

## When an answer comes back

The next sync matches it to the application. Read it, then save each point:

```bash
python3 scripts/rejection_replies.py feedback <application id> --area portfolio --theme "Shows process" --phrase "hard to see your role" --change "Open each case study with my role"
```

`--area` is `portfolio`, `resume`, `skills`, `experience`, `interview` or `other`. Use `--kind strength` for praise. Keep `--phrase` to a few words, never the whole email.

Then tell the user what it suggests and ask before changing anything. A resume change makes a new version (`docs/resumes.md`), so its results can be compared with the old one. For a portfolio, list the changes for the user to make.

One answer is one person's view. `rejection_replies.py summary` shows which points more than one employer made, and those come first.
