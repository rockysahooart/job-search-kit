#!/usr/bin/env python3
"""Load config/settings.json and config/profile.json into the workspace.

  python3 scripts/settings.py apply             # validate, then update the database and web/.env.local
  python3 scripts/settings.py approve KEY ... --note "their words"
                                                # approve application answers the user agreed to
  python3 scripts/settings.py set KEY JSON      # store one extra setting (for example gmail_schedule)
  python3 scripts/settings.py show

Idempotent: run it again after editing either file. Anything the user has not
stated stays empty. Answers start as drafts and are filled into forms only
after the user approves them.
"""
import argparse, json, re, sys
from cwlib import ROOT, dollar, psql, query_json, settings, table, upsert_env

PROFILE = ROOT / "config" / "profile.json"
REQUIRED = ("name", "email", "city", "timezone", "role_noun", "titles")
STORED = ("name", "email", "phone", "linkedin", "portfolio", "city", "region", "country", "home_lat", "home_lon",
          "timezone", "role_noun", "titles", "years_experience")

NO_MODE = "apply_mode was removed and does nothing: the user always presses submit"
ONLY_SAID = "Only what the user said"
SELF_ID = "Voluntary self-identification. The user answers it."
STANDARD_ANSWERS = [
    # key, phrasings, only the user may answer, note
    ("work_authorization", ["Are you legally authorized to work in this country?"], False, "From settings"),
    ("visa_sponsorship", ["Will you now or in the future require sponsorship?"], False, "From settings"),
    ("portfolio_url", ["Portfolio", "Website"], False, "From settings"),
    ("linkedin_url", ["LinkedIn profile", "LinkedIn URL"], False, "From settings"),
    ("salary_expectation", ["Desired salary", "Compensation expectations"], False, ONLY_SAID),
    ("relocation", ["Are you willing to relocate?"], False, ONLY_SAID),
    ("start_date", ["When can you start?"], False, ONLY_SAID),
    ("eeo_gender", ["Gender"], True, SELF_ID),
    ("eeo_race_ethnicity", ["Race", "Ethnicity"], True, SELF_ID),
    ("eeo_veteran", ["Veteran status"], True, SELF_ID),
    ("eeo_disability", ["Disability status"], True, SELF_ID),
    ("legal_attestation", ["I certify that the information is true", "electronic signature"], True, "The user signs."),
    ("background_check_consent", ["background check"], True, "The user decides."),
    ("non_compete", ["non-compete", "arbitration", "restrictive covenant"], True, "The user decides."),
]


def lit(v):
    if v is None or v == "":
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, dict)):
        return dollar(json.dumps(v, ensure_ascii=False)) + "::jsonb"
    return dollar(str(v))


def arr(items):
    return "array[" + ",".join(dollar(str(i)) for i in items) + "]::text[]" if items else "'{}'::text[]"


def month(s):
    if not s:
        return "null::date"
    if re.fullmatch(r"\d{4}", s):  # only a year is known; year_only keeps the dashboard from showing a month
        return f"'{s}-01-01'::date"
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", s):
        sys.exit(f"dates in config/profile.json are YYYY-MM, or YYYY when the resume gives only a year, not {s!r}")
    return f"'{s}-01'::date"


def year_only(r):
    return arr([k for k in ("start", "end") if len(r.get(k) or "") == 4])


def target_pattern(titles):
    """A case-insensitive Postgres regex that matches the wanted job titles."""
    return "|".join(r"\m" + re.sub(r"[^a-z0-9]+", "[^a-z0-9]+", t.lower().strip()) for t in titles if t.strip())


def store(key, value):
    return (f"insert into career.app_settings (key, value) values ({lit(key)}, {dollar(json.dumps(value))}::jsonb) "
            f"on conflict (key) do update set value = excluded.value, updated_at = now();")


def upsert(tbl, conflict, row, keep=()):
    """One idempotent insert. `row` maps columns to SQL literals."""
    sets = ", ".join(f"{c} = excluded.{c}" for c in row if c != conflict and c not in keep)
    return (f"insert into career.{tbl} ({', '.join(row)}) values ({', '.join(row.values())}) "
            f"on conflict ({conflict}) do update set {sets};")


def apply(_):
    s = settings()
    missing = [k for k in REQUIRED if not s.get(k)]
    if missing:
        sys.exit("config/settings.json still needs: " + ", ".join(missing))
    if not query_json(f"select 1 from pg_timezone_names where name = {lit(s['timezone'])}"):
        sys.exit(f"unknown time zone {s['timezone']!r}; use a name such as America/New_York")
    if "apply_mode" in s:
        print(NO_MODE)
    prof = json.loads(PROFILE.read_text(encoding="utf-8-sig")) if PROFILE.exists() else {}
    said = prof.get("answers") or {}
    ref, pref = lit("config/settings.json"), lit("config/profile.json")

    sql = [store(k, s.get(k)) for k in STORED]
    sql.append(store("target_pattern", target_pattern(s["titles"])))
    sql.append(upsert("candidate_profile", "id", {
        "id": "1", "full_name": lit(s["name"]), "preferred_name": lit(s.get("preferred_name")), "email": lit(s["email"]),
        "phone": lit(s.get("phone")), "city": lit(s["city"]), "state": lit(s.get("region")), "country": lit(s.get("country")),
        "linkedin_url": lit(s.get("linkedin")), "portfolio_url": lit(s.get("portfolio")),
        "work_authorization": lit(s.get("work_authorization")), "requires_sponsorship": lit(s.get("requires_sponsorship")),
        "work_modes": arr(s.get("work_modes") or []), "desired_titles": arr(s["titles"]),
        "salary_expectation": lit(said.get("salary_expectation")), "earliest_start": lit(said.get("start_date")),
        "source_ref": ref}))
    for i, r in enumerate(prof.get("experience") or [], 1):
        bullets = [{"id": f"{r['key']}.{n}", "text": t} for n, t in enumerate(r.get("bullets") or [], 1)]
        sql.append(upsert("profile_experience", "key", {
            "key": lit(r["key"]), "kind": lit(r.get("kind") or "employment"), "title": lit(r["title"]),
            "organization": lit(r["organization"]), "client": lit(r.get("client")), "location": lit(r.get("location")),
            "start_month": month(r["start"]), "end_month": month(r.get("end")), "year_only": year_only(r), "employment_type": lit(r.get("employment_type")),
            "description": lit(r.get("description")), "bullets": lit(bullets), "sort_order": str(i), "source_ref": pref}))
    for r in prof.get("education") or []:
        sql.append(upsert("profile_education", "key", {
            "key": lit(r["key"]), "institution": lit(r.get("institution")), "degree": lit(r["degree"]), "field": lit(r.get("field")),
            "location": lit(r.get("location")), "start_month": month(r.get("start")), "end_month": month(r.get("end")),
            "year_only": year_only(r), "source_ref": pref}))
    for r in prof.get("certifications") or []:
        sql.append(upsert("profile_certifications", "key", {
            "key": lit(r["key"]), "name": lit(r["name"]), "issuer": lit(r.get("issuer")), "start_month": month(r.get("start")),
            "end_month": month(r.get("end")), "in_progress": lit(bool(r.get("in_progress"))), "year_only": year_only(r), "source_ref": pref}))
    for cat, items in (prof.get("skills") or {}).items():
        sql.append(upsert("profile_skills", "key", {
            "key": lit(re.sub(r"[^a-z0-9]+", "_", cat.lower())), "category": lit(cat), "items": arr(items), "source_ref": pref}))

    sponsor = s.get("requires_sponsorship")
    given = {"work_authorization": s.get("work_authorization"), "portfolio_url": s.get("portfolio"),
             "linkedin_url": s.get("linkedin"),
             "visa_sponsorship": None if sponsor is None else ("Yes" if sponsor else "No"), **said}
    known = {a[0] for a in STANDARD_ANSWERS}
    extra = [(k, [k.replace("_", " ")], False, ONLY_SAID) for k in given if k not in known]
    for key, examples, human, note in STANDARD_ANSWERS + extra:
        sql.append(f"""
insert into career.approved_answers (question_key, question_examples, answer_text, status, sensitive, human_only, source_ref, notes)
values ({lit(key)}, {arr(examples)}, {lit(None if human else given.get(key))}, 'draft', {lit(human)}, {lit(human)}, {pref}, {lit(note)})
on conflict (question_key) do update set question_examples = excluded.question_examples, notes = excluded.notes,
  status = case when career.approved_answers.answer_text is distinct from excluded.answer_text then 'draft'
                else career.approved_answers.status end,
  answer_text = excluded.answer_text;""")

    psql("begin;\n" + "\n".join(sql) + "\ncommit;", role="app")
    upsert_env(ROOT / "web" / ".env.local", {"NEXT_PUBLIC_TZ": s["timezone"]})
    print(f"settings applied for {s['name']}: {len(s['titles'])} job titles, "
          f"{len(prof.get('experience') or [])} roles, time zone {s['timezone']}")
    drafts = query_json("select question_key, answer_text from career.approved_answers "
                        "where status = 'draft' and not human_only and answer_text is not null order by 1")
    if drafts:
        print("\nAnswers waiting for the user's approval:")
        print(table(drafts))


def approve(a):
    for key in a.keys:
        r = query_json(f"""update career.approved_answers set status = 'approved', approved_at = now(), approved_note = {lit(a.note)}
                            where question_key = {lit(key)} and not human_only and answer_text is not null
                            returning question_key""", role="app")
        print(f"{key}: {'approved' if r else 'not approved (no answer yet, or only the user may answer it)'}")


def set_one(a):
    if a.key == "apply_mode":
        sys.exit(NO_MODE)
    # Plain times work too, because Windows shells remove the quotes that JSON needs.
    if a.key.endswith("_schedule") and not a.value[0].startswith("["):
        value = a.value
    else:
        value = json.loads(" ".join(a.value))
    psql(store(a.key, value), role="app")
    print(f"{a.key} saved")


def show(_):
    print(table(query_json("select key, value::text as value from career.app_settings order by key"), maxw=70))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    s.add_parser("apply").set_defaults(f=apply)
    x = s.add_parser("approve")
    x.add_argument("keys", nargs="+"); x.add_argument("--note", required=True, help="the user's words"); x.set_defaults(f=approve)
    x = s.add_parser("set"); x.add_argument("key"); x.add_argument("value", nargs="+"); x.set_defaults(f=set_one)
    s.add_parser("show").set_defaults(f=show)
    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
