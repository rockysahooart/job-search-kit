# Job feed

`scripts/job_discovery.py` reads the public job lists that Greenhouse, Lever and Ashby publish for about 650 companies. Those forms usually need no account, so what it finds can go straight to applying. It needs no sign-in, and it applies to nothing.

```bash
python3 scripts/job_discovery.py run
python3 scripts/job_discovery.py run --board stripe --dry-run
python3 scripts/job_discovery.py feed
python3 scripts/job_discovery.py runs
```

A full run takes about 15 minutes. It reads the companies with the most openings first and saves matches as it goes, so some show up early.

## What counts as a match

Set in `config/settings.json`, then run `python3 scripts/settings.py apply`:

| Setting | Meaning |
|---|---|
| `titles` | A posting's title must contain one of these |
| `search.titles_exclude` | Drops a posting whose title contains one |
| `search.home_terms` | Text that marks a job as near home |
| `search.country_terms`, `accept_remote`, `accept_hybrid_in_country` | Which other locations are fine |
| `search.max_years_required` | Drops a posting that asks for more years |
| `search.max_age_days` | Drops older postings |
| `search.signals` | Words that raise the fit score |

No matches is a real result. Widen `titles`, the years or the age, then run it again.

## More companies

Add to `boards`, anywhere in the list, in `config/discovery.json`. The token is the company's name in its job-board address, such as `stripe` in `boards.greenhouse.io/stripe`.

Jobs found anywhere else go in with `cw.py posting --company C --title T --url URL`.

## Where the form lives

The apply link decides whether a job needs an account. Greenhouse, Lever, Ashby and Workable do not. Workday, iCIMS, Taleo, SuccessFactors, Paycom, Oracle, ADP and UKG do. Anything else is unknown until the agent opens it. If a form turns out to need an account, `cw.py lead` records that.

## Reading each job

`python3 scripts/assess.py candidates` lists new jobs nobody has read yet, and `assess.py jd <id>` prints one. Save the reading (fit, gaps, resume to use) with `assess.py load FILE.json`. The format is at the top of the script.
