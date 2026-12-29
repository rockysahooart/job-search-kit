#!/usr/bin/env python3
"""cw: one command per request (see docs/requests.md).

Reads use career_reader; writes use career_app. Output is plain text tables
(or --json). The agent runs these; the user never needs to.

Core loop
  cw.py to-apply [--limit 20]           open jobs whose form needs no account, best fit first: apply to these
  cw.py lead <posting id> --why TEXT    the form needs an account (or something only the user can do): log it as a lead
  cw.py leads [--out FILE.md]           the account-needed list for the user, with links and the resume to use
  cw.py lead-done <posting id> applied|not_a_fit
  cw.py resume-log [<iteration>]        every resume version: parent, what changed, times sent, replies
  cw.py resume-diff <label A> <label B> what changed between two versions

Everything else
  cw.py check "<company or role>"        have I already applied to X?
  cw.py rejections [--month YYYY-MM]    every rejection this month (default: current month)
  cw.py followups                       applications needing follow-up (runs the rules first)
  cw.py strategy                        which resume strategies produce interviews
  cw.py weekly [--out FILE]             weekly job-search report (markdown)
  cw.py pipeline                        counts by status
  cw.py apps [--status S] [--limit N]   list applications
  cw.py timeline <application id>       full cited history of one application
  cw.py review                          everything not verified
  cw.py record --company C --role R [--date YYYY-MM-DD] [--resume base-v1] [--source linkedin]
                [--cover-letter-file F | --cover-letter TEXT] [--cover-letter-kind letter|written_answers]
  cw.py cover-letter <id> (--file F | --text T) [--kind ...]   store the letter sent with an application
               [--url URL] [--location L] [--notes N] [--status applied]
                                         record an application and the resume version used
  cw.py event <application id> <event_type> <to_status|-> --evidence TEXT [--date YYYY-MM-DD] [--ref REF]
  cw.py posting --company C --title T [--url URL] [--req R] [--location L] [--jd-file F] [--source code]
                [--skip REASON]          prints the posting id; --skip logs it as dismissed with the reason
  cw.py approve-resume <code> --note "user's words"   (only when the user approves)
  cw.py new-iteration <code> --family F --strategy S --name N [--source FILE]
                [--figma-file KEY --figma-page P --figma-node ID]
  cw.py new-version <iteration> <label> --note "what changed" [--posting ID] [--parent LABEL] [--pdf P] [--docx P] [--txt P]
  cw.py sql "<query>" [--write]         read any table or view; --write uses the writing role
  cw.py upload-files <label>            store that version's files privately (resume_files)
  cw.py interviews [--all]              upcoming interviews, and which still need preparation
  cw.py interview-add <application id> --at "YYYY-MM-DD HH:MM" --evidence TEXT [details as below]
  cw.py interview-set <interview id> [--at T] [--type T] [--round N] [--with NAMES] [--minutes N]
                [--join-url URL] [--join-details T] [--status S] [--outcome O] [--prep-file FILE.json]
                [--study-file FILE.json]
                                         times are in the user's time zone; the overview updates from these
"""
import argparse, hashlib, json, sys
from datetime import date
from pathlib import Path
from cwlib import ROOT, dollar, relative, psql, query_json, table

J = False


def show(rows, cols=None):
    print(json.dumps(rows, indent=2, default=str) if J else table(rows, cols))


def q(v):
    return "null" if v is None else dollar(str(v))


def c_check(a):
    rows = query_json(f"select * from career.find_applications({q(a.text)})")
    show(rows)
    if rows and not J:
        top = rows[0]
        print(f"\nBest match: {top['company']} / {top['role_title'] or '(role unknown)'} — status {top['status']}, "
              f"verification {top['verification']}. Postings in the queue:")
        show(query_json(f"""select id, stage, company, role_title from career.v_application_queue
                             where company ilike {q('%' + a.text + '%')} or role_title ilike {q('%' + a.text + '%')}"""))


def c_rejections(a):
    month = a.month or date.today().strftime("%Y-%m")
    rows = query_json(f"""select occurred_at::date as date, company, role, applied_at::date as applied, verification, view_url
                            from career.v_rejections where to_char(month, 'YYYY-MM') = {q(month)} order by occurred_at""")
    show(rows)
    if not J:
        print(f"\n{len(rows)} rejection(s) in {month}.")


def c_followups(a):
    n = psql("select career.refresh_follow_ups();", role="app", args=("-At",)).strip()
    rows = query_json("select due_on, overdue, action_type, company, role, status, notes from career.v_follow_ups_due")
    show(rows)
    if not J:
        print(f"\n{len(rows)} due within 3 days ({n} new from rules). Drafts only: nothing is ever sent automatically.")


def c_strategy(a):
    show(query_json("select * from career.v_resume_strategy_performance"))


def c_pipeline(a):
    show(query_json("select * from career.v_pipeline"))


def c_apps(a):
    where = f"where status::text = {q(a.status)} or effective_status = {q(a.status)}" if a.status else ""
    show(query_json(f"""select application_id as id, company, role, effective_status as status, applied_at::date as applied,
                               last_status_at::date as last, resume_version, verification
                          from career.v_applications {where} order by coalesce(last_status_at, first_seen_at) desc
                         limit {int(a.limit)}"""))


def c_timeline(a):
    show(query_json(f"""select occurred_at, event_type, to_status, verification, match, evidence, view_url
                          from career.v_timeline where application_id = {int(a.id)} order by occurred_at"""))


def c_review(a):
    show(query_json("select kind, ref, at::date, detail, status, reason from career.v_needs_review order by at desc limit 200"))


def c_weekly(a):
    s = query_json("select * from career.v_weekly_summary")[0]
    ev = query_json("""select occurred_at::date as date, company, role, event_type, verification from career.v_timeline
                        where occurred_at >= current_date - 7 order by occurred_at""")
    fu = query_json("select due_on, action_type, company, role from career.v_follow_ups_due")
    st = query_json("""select strategy_name, iteration, applications, interviews, interview_rate_pct, caveat
                         from career.v_resume_strategy_performance where iteration is null""")
    md = [f"# Job search report: {s['week_start']} to {s['week_end']}", "",
          f"- Applied: {s['applied']}", f"- Rejections: {s['rejected']}", f"- Interview invites: {s['interview_invites']}",
          f"- Offers: {s['offers']}", f"- Recruiter messages: {s['recruiter_messages']}",
          f"- Interviews in the next 7 days: {s['interviews_next_7d']}", f"- Follow-ups due: {s['follow_ups_due']}",
          f"- Active pipeline: {s['active_pipeline']}", f"- Gmail last synced: {s['gmail_last_synced']}", "",
          "## This week's events", "", table(ev) if ev else "None recorded.", "",
          "## Follow-ups due", "", table(fu) if fu else "None.", "",
          "## Resume strategies (all time)", "", table(st) if st else "No data.", "",
          "Counts come from the database; inferred items are marked in the events table. "
          "Run a Gmail sync first for current numbers."]
    text = "\n".join(md)
    if a.out:
        Path(a.out).write_text(text)
        print(f"written to {a.out}")
    else:
        print(text)


def resume_label(value):
    """Accept a version label (base-v1) or the resume's file path (resumes/....pdf)."""
    if not value or "/" not in value and not value.lower().endswith(".pdf"):
        return value
    rel = relative(value)
    hit = query_json(f"select label, status::text as status from career.resume_versions where file_pdf = {q(rel)} order by id desc limit 1")
    if not hit:
        sys.exit(f"no resume version registered for {rel}; register it with cw.py new-version")
    if hit[0]["status"] == "retired":
        print(f"warning: {hit[0]['label']} is retired; check which resume should be sent", file=sys.stderr)
    return hit[0]["label"]


def c_record(a):
    a.resume = resume_label(a.resume)
    # A bare date means that day where the user lives; store noon so it shows and sorts on that day.
    if a.date and len(a.date) == 10:
        when = f"case when {q(a.date)}::date = (now() at time zone career.tz())::date then now() else ({q(a.date)}::date + time '12:00') at time zone career.tz() end"
    else:
        when = f"{q(a.date)}::timestamptz" if a.date else "now()"
    app = psql(f"""select career.record_application({q(a.company)}, {q(a.role)}, {when}, {q(a.resume)}, {q(a.source)},
                   {q(a.url)}, {q(a.location)}, {q(a.notes)}, null, {q(a.status)}::career.application_status);""",
               role="app", args=("-At",)).strip()
    print(f"recorded application {app}")
    if a.cover_letter or a.cover_letter_file:
        set_cover_letter(app, a.cover_letter, a.cover_letter_file, a.cover_letter_kind)
    c_timeline(argparse.Namespace(id=app))


def set_cover_letter(app_id, text, path, kind):
    """Store the exact letter (or written answers) submitted with an application."""
    body = Path(path).read_text() if path else text
    body = (body or "").strip()
    if not body:
        raise SystemExit("cover letter is empty")
    n = psql(f"""update career.applications set cover_letter = {dollar(body)}, cover_letter_kind = {q(kind)},
                   cover_letter_at = now(), updated_at = now() where id = {int(app_id)} returning id;""",
             role="app", args=("-At",)).strip()
    print(f"cover letter stored on application {n}" if n else f"no application {app_id}")


def c_cover_letter(a):
    set_cover_letter(a.id, a.text, a.file, a.kind)


def c_event(a):
    to = "null" if a.to_status == "-" else f"{q(a.to_status)}::career.application_status"
    # A bare date means that day where the user lives; store noon so it shows and sorts on that day.
    if a.date and len(a.date) == 10:
        when = f"case when {q(a.date)}::date = (now() at time zone career.tz())::date then now() else ({q(a.date)}::date + time '12:00') at time zone career.tz() end"
    else:
        when = f"{q(a.date)}::timestamptz" if a.date else "now()"
    r = psql(f"""select career.add_event({int(a.id)}, {q(a.event_type)}::career.event_type, {to}, {when}, {q(a.evidence)},
                 'manual', {q(a.ref)});""", role="app", args=("-At",)).strip()
    print("event", r or "already recorded")


def c_posting(a):
    """Record a job posting (or a skipped one with --skip REASON) and print its id.

    upsert_company is called inline rather than in a CTE: query_json wraps an
    insert as `with t as (<insert>) select ...`, and Postgres rejects a
    data-modifying statement nested inside another WITH or a subquery."""
    jd = Path(a.jd_file).read_text() if a.jd_file else None
    company = f"career.upsert_company({q(a.company)}, 'verified', 'job_board', {q(a.url or 'manual')})"
    skip = a.skip is not None
    rows = query_json(f"""
      insert into career.job_postings (company_id, title, url, external_job_id, location, jd_text, source_id,
                                       verification, source_kind, source_ref, dismissed, fit_notes)
      select {company}, {q(a.title)}, {q(a.url)}, {q(a.req)}, {q(a.location)}, {q(jd)},
             (select id from career.application_sources where code = {q(a.source)}),
             case when {q(a.url)}::text is null then 'unknown' else 'verified' end::career.verification,
             'job_board', {q(a.url)}, {'true' if skip else 'false'}, {q(a.skip)}
      on conflict do nothing returning id""", role="app")
    if rows:
        print(f"posting {rows[0]['id']} {'skipped' if skip else 'added'}")
        return
    found = query_json(f"""
      select id from career.job_postings
       where ({q(a.url)}::text is not null and url = {q(a.url)})
          or (company_id = {company}
              and coalesce(title_norm, '') = coalesce(career.norm_role({q(a.title)}), '')
              and coalesce(external_job_id, '') = coalesce({q(a.req)}::text, ''))
       order by id limit 1""", role="app")
    if not found:
        sys.exit("posting conflicted with an existing row but none was found")
    pid = found[0]["id"]
    if skip:
        psql(f"""update career.job_postings set dismissed = true, fit_notes = {q(a.skip)}, updated_at = now()
                  where id = {int(pid)};""", role="app")
        print(f"posting {pid} already recorded; marked skipped")
    else:
        print(f"posting {pid} already recorded")


def c_approve(a):
    if not query_json(f"select 1 from career.resume_iterations where code = {q(a.code)}"):
        sys.exit(f"no resume called {a.code}; add it with new-iteration first")
    psql(f"""update career.resume_iterations set status = 'approved', approved_at = now(), approved_note = {q(a.note)}
              where code = {q(a.code)};
             update career.resume_versions set status = 'approved' where iteration_code = {q(a.code)} and kind = 'base';""",
         role="app")
    print(f"{a.code} approved")


def c_new_iteration(a):
    psql(f"""insert into career.resume_iterations (code, strategy_family, strategy_name, name, content_source, figma_file_key, figma_page, figma_node_id, notes)
             values ({q(a.code)}, {q(a.family)}, {q(a.strategy)}, {q(a.name)}, {q(a.source)}, {q(a.figma_file)}, {q(a.figma_page)}, {q(a.figma_node)}, 'draft, awaiting approval')
             on conflict (code) do nothing;""", role="app")
    print(f"iteration {a.code} registered (draft, awaiting approval)")


def c_new_version(a):
    """A version is never overwritten: a changed resume gets a new label."""
    if query_json(f"select 1 from career.resume_versions where label = {q(a.label)}"):
        sys.exit(f"{a.label} already exists. Versions are never overwritten; use a new label.")
    if a.parent and not query_json(f"select 1 from career.resume_versions where label = {q(a.parent)}"):
        sys.exit(f"no version called {a.parent}")
    rel = lambda f: f and relative(f)
    psql(f"""insert into career.resume_versions (iteration_code, label, kind, parent_version_id, job_posting_id,
               file_pdf, file_docx, file_txt, change_note, status)
             values ({q(a.iteration)}, {q(a.label)}, {q('tailored' if a.posting else 'base')},
                     (select id from career.resume_versions where label = {q(a.parent)}),
                     {a.posting or 'null'}, {q(rel(a.pdf))}, {q(rel(a.docx))}, {q(rel(a.txt))}, {q(a.note)},
                     (select status from career.resume_iterations where code = {q(a.iteration)}));""", role="app")
    print(f"version {a.label} registered")
    if a.pdf or a.docx or a.txt:
        c_upload(a)


# ---- the core loop: apply, log leads, resume history ----
def c_to_apply(a):
    show(query_json(f"""
      select id, company, title, coalesce(location, '') as location, posted_at::date::text as posted, fit_score as fit,
             coalesce(recommended_resume, (select label from career.v_resume_versions where status = 'approved' and kind = 'base'
                                            order by id desc limit 1), 'none approved') as resume, url
        from career.v_apply_list where route = 'no_account' and lead_note is null
       order by priority nulls last, fit_score desc nulls last, posted_at desc nulls last limit {int(a.limit)}"""))


def c_lead(a):
    r = query_json(f"""update career.job_postings set account_needed = {'null' if a.other else 'true'}, lead_note = {q(a.why)},
                       lead_status = 'open', updated_at = now() where id = {int(a.id)} returning id""", role="app")
    print(f"posting {a.id} is now a lead" if r else f"no posting {a.id}")


def c_lead_done(a):
    r = query_json(f"""update career.job_postings p set lead_status = {q(a.status)}, updated_at = now()
                       where id = {int(a.id)} returning id""", role="app")
    print(f"lead {a.id}: {a.status}" if r else f"no posting {a.id}")
    if r and a.status == "applied":
        print("Now record the application with: cw.py record")


def c_leads(a):
    rows = query_json("""select id, company, title, coalesce(location, '') as location, posted_at::date::text as posted, fit_score as fit,
                                coalesce(recommended_resume, '') as resume, coalesce(lead_note, 'Needs an account') as why, url
                           from career.v_apply_list where route = 'account' or lead_note is not null
                          order by priority nulls last, fit_score desc nulls last, posted_at desc nulls last""")
    if not a.out:
        return show(rows)
    text = "# Applications that need an account\n\n" + "".join(
        f"- [{r['company']}: {r['title']}]({r['url']}). {r['location']}. {r['why']}." + (f" Resume: {r['resume']}." if r["resume"] else "") + "\n"
        for r in rows)
    Path(a.out).write_text(text)
    print(f"wrote {a.out} ({len(rows)} leads)")


def c_resume_log(a):
    show(query_json(f"""select label, coalesce(parent, '') as parent, kind, status, coalesce(change_note, '') as changed,
                               coalesce(made_for_company, '') as made_for, sent, conversations, rejected, created_at::date::text as made
                          from career.v_resume_versions {f"where iteration_code = {q(a.iteration)}" if a.iteration else ""} order by id"""))


def c_resume_diff(a):
    import difflib
    text = {}
    for label in (a.a, a.b):
        r = query_json(f"""select convert_from(f.bytes, 'UTF8') as body from career.resume_files f join career.resume_versions v
                             on v.id = f.resume_version_id where v.label = {q(label)} and f.format = 'txt' order by f.id desc limit 1""")
        if not r:
            sys.exit(f"{label} has no text file stored; add one with new-version --txt")
        text[label] = [l.strip() for l in r[0]["body"].splitlines() if l.strip()]
    lines = [l for l in difflib.unified_diff(text[a.a], text[a.b], a.a, a.b, lineterm="", n=0) if not l.startswith("@@")]
    print("\n".join(lines) or "no differences")


def c_upload(a):
    v = query_json(f"select id, file_pdf, file_docx, file_txt from career.resume_versions where label = {q(a.label)}")
    if not v:
        sys.exit("unknown version")
    v = v[0]
    mimes = {"pdf": "application/pdf", "txt": "text/plain",
             "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
    for fmt in ("pdf", "docx", "txt"):
        rel = v[f"file_{fmt}"]
        if not rel:
            continue
        p = ROOT / rel
        if not p.exists():
            print(f"skip {fmt}: {rel} not on disk yet")
            continue
        data = p.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        psql(f"""insert into career.resume_files (resume_version_id, format, filename, mime_type, bytes, sha256, source_path)
                 values ({v['id']}, '{fmt}', {q(p.name)}, '{mimes[fmt]}', decode('{data.hex()}', 'hex'), '{sha}', {q(rel)})
                 on conflict (resume_version_id, format, sha256) do nothing;""", role="app")
        print(f"stored {fmt} ({len(data)} bytes)")


def c_sql(a):
    if a.write:
        print(psql(a.query, role="app", args=("-At",)).strip() or "done")
    else:
        show(query_json(a.query, role="reader"))


# ---- interviews: what the top of the overview shows ----
def c_interviews(a):
    where = "" if a.all else "and i.status in ('requested', 'scheduled', 'rescheduled') and (i.scheduled_at is null or i.scheduled_at > now() - interval '14 days')"
    show(query_json(f"""
      select i.id, i.application_id as app, c.name as company, a.role_title as role, i.interview_type as type, i.round,
             to_char(i.scheduled_at at time zone career.tz(), 'YYYY-MM-DD HH24:MI') as at, i.status, i.interviewers as "with",
             jsonb_array_length(i.prep) as prep_items, i.join_url is not null as link,
             case when i.scheduled_at < now() then 'record the result'
                  when i.scheduled_at is null then 'needs a time'
                  when jsonb_array_length(i.prep) = 0 then 'needs preparation' else '' end as todo
        from career.interviews i join career.applications a on a.id = i.application_id
        join career.companies c on c.id = a.company_id
       where a.merged_into_id is null {where} order by i.scheduled_at nulls last"""))


def interview_sets(a):
    """Column = SQL literal, for the options that were given."""
    out = {}
    if a.at:
        out["scheduled_at"] = f"{q(a.at)}::timestamptz"   # PGTZ is the user's time zone
    for opt, col in (("type", "interview_type"), ("with_", "interviewers"), ("join_url", "join_url"),
                     ("join_details", "join_details"), ("status", "status"), ("outcome", "outcome"), ("notes", "notes")):
        if getattr(a, opt):
            out[col] = q(getattr(a, opt))
    for opt, col in (("round", "round"), ("minutes", "duration_min")):
        if getattr(a, opt) is not None:
            out[col] = str(int(getattr(a, opt)))
    if a.join_url and not a.join_url.startswith("https://"):
        sys.exit("--join-url must start with https://")
    if a.prep_file:
        items = json.loads(Path(a.prep_file).read_text(encoding="utf-8-sig"))
        if not isinstance(items, list) or not all(isinstance(i, dict) and i.get("text") for i in items):
            sys.exit('the prep file is a list of {"text": "...", "href": "optional link"}')
        out["prep"] = dollar(json.dumps(items, ensure_ascii=False)) + "::jsonb"
    if a.study_file:
        study = json.loads(Path(a.study_file).read_text(encoding="utf-8-sig"))
        if not isinstance(study, dict) or not (study.get("questions") or study.get("terms")):
            sys.exit('the study file is an object with "questions" and "terms" (see docs/interviews.md)')
        out["study"] = dollar(json.dumps(study, ensure_ascii=False)) + "::jsonb"
    return out


def c_interview_add(a):
    if not a.at:
        sys.exit("--at is required")
    if not query_json(f"select 1 from career.applications where id = {int(a.id)}"):
        sys.exit(f"no application {a.id}; find its number with: cw.py apps")
    cols = {"application_id": str(int(a.id)), "verification": "'verified'", "source_kind": "'gmail'" if a.ref else "'manual'",
            "source_ref": q(a.ref or "stated by the user"), "evidence": q(a.evidence), **interview_sets(a)}
    same = query_json(f"select id from career.interviews where application_id = {int(a.id)} and scheduled_at = {q(a.at)}::timestamptz")
    if same:
        print(f"interview {same[0]['id']} already recorded; use interview-set to change it")
        return
    r = query_json(f"insert into career.interviews ({', '.join(cols)}) values ({', '.join(cols.values())}) returning id", role="app")
    psql(f"""select career.add_event({int(a.id)}, 'interview_scheduled', 'interviewing', now(), {q(a.evidence)},
             '{'gmail' if a.ref else 'manual'}', {q('interview:' + str(r[0]['id']))});""", role="app")
    print(f"interview {r[0]['id']} added")


def c_interview_set(a):
    sets = interview_sets(a)
    if not sets:
        sys.exit("nothing to change")
    r = query_json(f"update career.interviews set {', '.join(f'{k} = {v}' for k, v in sets.items())}, updated_at = now() "
                   f"where id = {int(a.id)} returning id", role="app")
    print(f"interview {a.id} updated" if r else f"no interview {a.id}")


# ---- outreach: messages sent to recruiters, design leads and studios ----
def c_outreach_log(a):
    import cwlib as _c
    text = open(a.message_file, encoding="utf-8").read().strip() if a.message_file else a.message
    d = lambda v: "null" if v in (None, "") else _c.dollar(str(v))
    when = f"'{a.date}'::date" if a.date else "(now() at time zone career.tz())::date"
    posted = {"yes": "true", "no": "false"}.get(a.posted_about_role or "", "null")
    extra_cols = "posted_about_role, role_post_url, connection_degree"
    extra_vals = f"{posted}, {d(a.role_post_url)}, {d(a.degree)}"
    if a.draft:
        # Logged before sending: no sent_on, status 'draft', one draft per person per channel.
        conflict = """on conflict (channel, lower(contact)) where status = 'draft' do update set
          message_text = coalesce(excluded.message_text, career.outreach.message_text),
          organization = excluded.organization, recipient_role = coalesce(excluded.recipient_role, career.outreach.recipient_role),
          opportunity = coalesce(excluded.opportunity, career.outreach.opportunity),
          posted_about_role = coalesce(excluded.posted_about_role, career.outreach.posted_about_role),
          role_post_url = coalesce(excluded.role_post_url, career.outreach.role_post_url),
          connection_degree = coalesce(excluded.connection_degree, career.outreach.connection_degree),
          application_id = coalesce(excluded.application_id, career.outreach.application_id), updated_at = now()"""
        when, status = "null", "draft"
    else:
        conflict = """on conflict (channel, contact, sent_on) do update set message_text = coalesce(excluded.message_text, career.outreach.message_text),
        subject = coalesce(excluded.subject, career.outreach.subject), updated_at = now()"""
        status = 'pending' if a.channel == 'linkedin_connect' else 'sent'
    r = _c.query_json(f"""insert into career.outreach (channel, organization, recipient_name, recipient_role, contact,
        found_via, opportunity, subject, message_text, gmail_message_id, gmail_thread_id, sent_on, status, application_id, {extra_cols})
      values ({d(a.channel)}, {d(a.org)}, {d(a.name)}, {d(a.role)}, {d(a.contact)}, {d(a.found_via)}, {d(a.opportunity)},
              {d(a.subject)}, {d(text)}, {d(a.gmail_id)}, {d(a.gmail_thread or a.gmail_id)}, {when},
              {d(status)}, {a.application_id or 'null'}, {extra_vals})
      {conflict}
      returning id, channel, organization, recipient_name, sent_on, status""", role="app")
    print(json.dumps(r[0]))


def c_outreach_sent(a):
    """Turn a logged draft into a send, the moment it is actually sent."""
    import cwlib as _c
    when = f"'{a.date}'::date" if a.date else "(now() at time zone career.tz())::date"
    r = _c.query_json(f"""update career.outreach
        set status = case when channel = 'linkedin_connect' then 'pending' else 'sent' end,
            sent_on = {when}, message_text = coalesce({_c.dollar(a.message) if a.message else 'null'}, message_text), updated_at = now()
      where status = 'draft' and lower(contact) = lower({_c.dollar(a.contact)})
      returning id, channel, organization, recipient_name, sent_on, status""", role="app")
    if not r: sys.exit(f"No draft for {a.contact}")
    print(json.dumps(r))


def c_outreach_reply(a):
    import cwlib as _c
    when = f"'{a.date}'::date" if a.date else "(now() at time zone career.tz())::date"
    note = "null" if not a.note else _c.dollar(a.note)
    r = _c.query_json(f"""update career.outreach set status = {_c.dollar(a.status)},
        replied_on = case when {_c.dollar(a.status)} in ('no_reply', 'pending', 'sent') then replied_on else {when} end,
        reply_note = coalesce({note}, reply_note), updated_at = now()
      where id = (select id from career.outreach where lower(contact) = lower({_c.dollar(a.contact)}) order by sent_on desc, id desc limit 1)
      returning id, organization, recipient_name, status, replied_on""", role="app")
    if not r: sys.exit(f"No outreach row for {a.contact}")
    print(json.dumps(r[0]))


def c_outreach_list(a):
    import cwlib as _c
    print(_c.table(_c.query_json("""select id, sent_on, channel, organization, recipient_name, status, replied_on
        from career.outreach order by sent_on desc, id desc""", "reader"), maxw=40))


def c_outreach_export(a):
    import csv, cwlib as _c
    rows = _c.query_json("select * from career.outreach order by sent_on, id", "reader")
    with open(a.out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else ["id"]); w.writeheader(); w.writerows(rows)
    print(f"{len(rows)} rows -> {a.out}")


def main():
    global J
    p = argparse.ArgumentParser()
    p.add_argument("--json", action="store_true")
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("check"); x.add_argument("text"); x.set_defaults(f=c_check)
    o = s.add_parser("outreach", help="log messages sent to people and their replies").add_subparsers(dest="ocmd", required=True)
    x = o.add_parser("log", help="record a message the moment it is sent")
    x.add_argument("--channel", required=True, choices=["email", "linkedin_inmail", "linkedin_connect", "linkedin_dm"])
    x.add_argument("--org", required=True); x.add_argument("--name", required=True); x.add_argument("--role")
    x.add_argument("--contact", required=True, help="email address or LinkedIn profile URL")
    x.add_argument("--found-via"); x.add_argument("--opportunity"); x.add_argument("--subject")
    x.add_argument("--message"); x.add_argument("--message-file"); x.add_argument("--gmail-id"); x.add_argument("--gmail-thread")
    x.add_argument("--date", help="YYYY-MM-DD, default today"); x.add_argument("--application-id", type=int)
    x.add_argument("--draft", action="store_true", help="log the message before sending it (status draft, no sent date)")
    x.add_argument("--posted-about-role", choices=["yes", "no"], help="has this person posted about the role?")
    x.add_argument("--role-post-url"); x.add_argument("--degree", choices=["1st", "2nd", "3rd", "out"])
    x.set_defaults(f=c_outreach_log)
    x = o.add_parser("sent", help="mark a logged draft as sent, the moment it goes out")
    x.add_argument("--contact", required=True); x.add_argument("--date"); x.add_argument("--message", help="final text, if edited")
    x.set_defaults(f=c_outreach_sent)
    x = o.add_parser("reply", help="record a reply or outcome for the latest message to a contact")
    x.add_argument("--contact", required=True)
    x.add_argument("--status", default="replied", choices=["replied", "call_booked", "no_reply", "bounced", "auto_reply", "pending", "sent"])
    x.add_argument("--date"); x.add_argument("--note"); x.set_defaults(f=c_outreach_reply)
    x = o.add_parser("list"); x.set_defaults(f=c_outreach_list)
    x = o.add_parser("export"); x.add_argument("--out", required=True); x.set_defaults(f=c_outreach_export)
    x = s.add_parser("rejections"); x.add_argument("--month"); x.set_defaults(f=c_rejections)
    x = s.add_parser("followups"); x.set_defaults(f=c_followups)
    x = s.add_parser("strategy"); x.set_defaults(f=c_strategy)
    x = s.add_parser("pipeline"); x.set_defaults(f=c_pipeline)
    x = s.add_parser("apps"); x.add_argument("--status"); x.add_argument("--limit", default=50); x.set_defaults(f=c_apps)
    x = s.add_parser("timeline"); x.add_argument("id"); x.set_defaults(f=c_timeline)
    x = s.add_parser("review"); x.set_defaults(f=c_review)
    x = s.add_parser("weekly"); x.add_argument("--out"); x.set_defaults(f=c_weekly)
    x = s.add_parser("record")
    for o in ("company", "role"):
        x.add_argument(f"--{o}", required=True)
    for o in ("date", "resume", "source", "url", "location", "notes"):
        x.add_argument(f"--{o}")
    x.add_argument("--status", default="applied")
    x.add_argument("--cover-letter", help="exact text submitted")
    x.add_argument("--cover-letter-file", help="file holding the exact text submitted")
    x.add_argument("--cover-letter-kind", default="letter", choices=["letter", "written_answers"])
    x.set_defaults(f=c_record)
    x = s.add_parser("cover-letter", help="store the cover letter sent with an application")
    x.add_argument("id"); x.add_argument("--text"); x.add_argument("--file")
    x.add_argument("--kind", default="letter", choices=["letter", "written_answers"])
    x.set_defaults(f=c_cover_letter)
    x = s.add_parser("event"); x.add_argument("id"); x.add_argument("event_type"); x.add_argument("to_status")
    x.add_argument("--evidence", required=True); x.add_argument("--date"); x.add_argument("--ref"); x.set_defaults(f=c_event)
    x = s.add_parser("posting")
    for o in ("company", "title"):
        x.add_argument(f"--{o}", required=True)
    for o in ("url", "req", "location", "jd-file", "source"):
        x.add_argument(f"--{o}")
    x.add_argument("--skip", metavar="REASON", help="log a posting you are not applying to (dismissed, reason in fit_notes)")
    x.set_defaults(f=c_posting)
    x = s.add_parser("approve-resume"); x.add_argument("code"); x.add_argument("--note", required=True); x.set_defaults(f=c_approve)
    x = s.add_parser("new-iteration"); x.add_argument("code")
    for o in ("family", "strategy", "name"):
        x.add_argument(f"--{o}", required=True)
    x.add_argument("--source", help="where the text lives, for example resumes/base.docx")
    x.add_argument("--figma-file"); x.add_argument("--figma-page"); x.add_argument("--figma-node")
    x.set_defaults(f=c_new_iteration)
    x = s.add_parser("new-version"); x.add_argument("iteration"); x.add_argument("label")
    for o in ("posting", "parent", "pdf", "docx", "txt"):
        x.add_argument(f"--{o}")
    x.add_argument("--note", help="what changed from the parent, in one line"); x.set_defaults(f=c_new_version)
    x = s.add_parser("upload-files"); x.add_argument("label"); x.set_defaults(f=c_upload)
    x = s.add_parser("to-apply"); x.add_argument("--limit", default=20); x.set_defaults(f=c_to_apply)
    x = s.add_parser("lead"); x.add_argument("id"); x.add_argument("--why", required=True); x.set_defaults(f=c_lead)
    x.add_argument("--other", action="store_true", help="blocked by something other than an account, such as a CAPTCHA")
    x = s.add_parser("leads"); x.add_argument("--out"); x.set_defaults(f=c_leads)
    x = s.add_parser("lead-done"); x.add_argument("id"); x.add_argument("status", choices=["applied", "not_a_fit"]); x.set_defaults(f=c_lead_done)
    x = s.add_parser("resume-log"); x.add_argument("iteration", nargs="?"); x.set_defaults(f=c_resume_log)
    x = s.add_parser("resume-diff"); x.add_argument("a"); x.add_argument("b"); x.set_defaults(f=c_resume_diff)
    x = s.add_parser("sql"); x.add_argument("query"); x.add_argument("--write", action="store_true"); x.set_defaults(f=c_sql)
    x = s.add_parser("interviews"); x.add_argument("--all", action="store_true"); x.set_defaults(f=c_interviews)
    for name, f in (("interview-add", c_interview_add), ("interview-set", c_interview_set)):
        x = s.add_parser(name); x.add_argument("id"); x.add_argument("--at", help="YYYY-MM-DD HH:MM, the user's time zone")
        x.add_argument("--type", choices=["recruiter_screen", "hiring_manager", "portfolio_review", "panel", "technical",
                                          "design_exercise", "onsite", "final", "other", "unknown"])
        x.add_argument("--round", type=int); x.add_argument("--minutes", type=int); x.add_argument("--with", dest="with_")
        x.add_argument("--join-url"); x.add_argument("--join-details"); x.add_argument("--notes"); x.add_argument("--prep-file")
        x.add_argument("--study-file")
        x.add_argument("--status", choices=["requested", "scheduled", "completed", "cancelled", "rescheduled", "no_show"])
        x.add_argument("--outcome", choices=["advanced", "rejected", "pending", "unknown"])
        if name == "interview-add":
            x.add_argument("--evidence", required=True, help="what the email or the user said")
            x.add_argument("--ref", help="Gmail message id")
        x.set_defaults(f=f)
    a = p.parse_args()
    J = a.json
    try:
        a.f(a)
    except RuntimeError as err:  # a database refusal: show its reason, not a traceback
        sys.exit(str(err).replace("psql:<stdin>:", "database, line "))


if __name__ == "__main__":
    main()
