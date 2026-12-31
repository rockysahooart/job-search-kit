#!/usr/bin/env python3
"""Installs the kit into a temporary folder with made-up data and tries every main part.

  python3 tests/install.py              # uses port 54399 for its own database, and 4311
  python3 tests/install.py --schedule   # also adds and removes real scheduled jobs (test computers only)

The folder has a space and an accent in its name, as some people's user folders do.
"""
import json, os, shutil, subprocess, sys, urllib.request
from datetime import datetime, timedelta
from pathlib import Path

if os.name == "nt" and not sys.flags.utf8_mode:
    sys.exit(subprocess.run([sys.executable, *sys.argv], env=dict(os.environ, PYTHONUTF8="1")).returncode)

KIT = Path(__file__).resolve().parent.parent
HOME = Path.home() / f"kit-test-{os.getpid()}"  # an ordinary folder, as a user would make
W = HOME / "José job search"
URL = "http://localhost:4311"
NAME, TEXT = "Zoë Łukasz", "Grew “weekly” reports from 3 to 12 teams, café included"
failed = []


def run(*args, ok=True):
    r = subprocess.run([sys.executable, *args], cwd=W, capture_output=True, text=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
    out = (r.stdout + r.stderr).strip()
    if ok and r.returncode:
        raise RuntimeError(f"{' '.join(args)}\n{out[-3000:]}")
    return out


def sql(q):
    return run("scripts/cw.py", "sql", q)


def step(name):
    def wrap(f):
        try:
            note = f()
            print(f"PASS  {name}" + (f"  ({note})" if note else ""), flush=True)
        except Exception as err:
            failed.append(name)
            print(f"FAIL  {name}\n      " + str(err).replace("\n", "\n      "), flush=True)
    return wrap


def need(cond, why):
    if not cond:
        raise AssertionError(why)


def get(path):
    with urllib.request.urlopen(URL + path, timeout=30) as r:
        return r.status, r.read().decode("utf-8")


# Only what is published, so nothing personal or left over is copied.
for f in subprocess.run(["git", "-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "app"], cwd=KIT, capture_output=True, check=True).stdout.decode("utf-8").split("\0"):
    if f and (KIT / f).is_file():
        to = W / Path(f).relative_to("app")
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KIT / f, to)


@step("the needed programs are found")
def _():
    return run("scripts/setup.py", "check").replace("\n", "; ")


@step("nothing is built without a resume")
def _():
    need("NOT SHARED YET" in run("scripts/setup.py", "check", ok=False), "check should say the resume is missing")
    for args in (["local", "--port", "54399"], ["web"], ["cloud", "--ref", "x", "--host", "x"]):
        need("STOP: there is no resume" in run("scripts/setup.py", *args, ok=False), f"{args[0]} went ahead without a resume")
    cv = W / "Zoë résumé.txt"
    cv.write_text("too short", encoding="utf-8")
    need("too short" in run("scripts/setup.py", "resume", str(cv), ok=False), "an empty resume was accepted")
    cv.write_text(f"{NAME}\n" + f"{TEXT}\n" * 12, encoding="utf-8")
    run("scripts/setup.py", "resume", str(cv))
    need("example person" in run("scripts/setup.py", "local", "--port", "54399", ok=False), "the example profile was accepted")
    need(not (W / ".env").exists() and not (W / "data" / "postgres").exists() and not (W / "web" / "node_modules").exists(), "something was built")
    need("Resume      saved" in run("scripts/setup.py", "check"), "the resume was not found")


@step("a private database is created")
def _():
    for f, change in (("settings", {"name": NAME}), ("profile", None)):
        d = json.loads((W / "config" / f"{f}.example.json").read_text(encoding="utf-8"))
        if change:
            d.update(change)
        else:
            d["experience"][0]["bullets"] = [TEXT]
            # what many resumes leave out: a school, a course provider and the month
            d["education"][0].update(institution=None, degree="High school diploma", start=None, end="2022")
            d["certifications"] = [{"key": "course", "name": "Beginner IT course", "issuer": None, "in_progress": True}]
        # with a byte-order mark, as Windows PowerShell writes it
        (W / "config" / f"{f}.json").write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8-sig")
    run("scripts/setup.py", "local", "--port", "54399")
    run("scripts/settings.py", "apply")
    need("up to date" in run("scripts/setup.py", "local", "--port", "54399"), "a second run should change nothing")


@step("the dashboard is built and starts")
def _():
    run("scripts/setup.py", "web")
    need("running at" in run("scripts/workspace.py", "start"), "not running")
    need(get("/api/health")[0] == 200, "health")


@step("security tests")
def _():
    return run("tests/test_security.py").splitlines()[-1]


@step("a resume PDF is made and stored")
def _():
    run("scripts/cw.py", "new-iteration", "base", "--family", "base", "--strategy", "Base resume", "--name", "Base resume")
    out = run("scripts/resume.py", "build", "base-v1", "--iteration", "base", "--note", "First version")
    need((W / "resumes" / "base-v1" / "Zoe_Lukasz_Resume.pdf").read_bytes()[:5] == b"%PDF-", "not a PDF")
    text = (W / "resumes" / "base-v1" / "Zoe_Lukasz_Resume.txt").read_text(encoding="utf-8")
    need(NAME in text and "café" in text, f"accents were lost: {text[:300]}")
    need("High school diploma" in text and "2022" in text and "None" not in text, f"a missing school or month: {text[:900]}")
    stored = sql("select file_pdf, file_txt from career.resume_versions")
    need("resumes/base-v1/Zoe_Lukasz_Resume.pdf" in stored and "\\" not in stored, stored)
    need(not list((W / "data").glob("print-*")) or os.name == "nt", "temporary files left behind")
    return out.splitlines()[0]


@step("a cover letter PDF is made")
def _():
    (W / "letter.txt").write_text(f"Hello,\n\n{TEXT}.\n\nBest,", encoding="utf-8")
    return run("scripts/resume.py", "letter", "acme", "letter.txt")


@step("jobs, leads and applications are saved")
def _():
    (W / "jd.txt").write_text(f"Two years of SQL.\nSecond line – {NAME}", encoding="utf-8")
    run("scripts/cw.py", "posting", "--company", "Société Générique", "--title", "Data Analyst", "--url", "https://example.wd1.myworkdayjobs.com/x/1",
        "--location", "Remote, United States", "--jd-file", "jd.txt")
    pid = json.loads(sql("select id from career.job_postings").splitlines()[-1].strip())
    run("scripts/cw.py", "lead", str(pid), "--why", "Workday account")
    run("scripts/cw.py", "leads", "--out", "leads.md")
    need("Société" in (W / "leads.md").read_text(encoding="utf-8"), "lead file")
    run("scripts/cw.py", "record", "--company", "Brightwater", "--role", "Analyst", "--resume", "base-v1", "--cover-letter-file", "letter.txt")
    body = sql("select count(*) as n from career.applications where cover_letter like '%“weekly”%' and position(chr(13) in cover_letter) = 0")
    need(body.splitlines()[-1].strip() == "1", "letter changed when stored: " + body)
    need("base-v1" in run("scripts/cw.py", "resume-log"), "resume log")
    aid = sql("select id from career.applications").splitlines()[-1].strip()
    at = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d 14:00")
    run("scripts/cw.py", "interview-add", aid, "--at", at, "--type", "hiring_manager", "--with", NAME, "--evidence", "Calendar invite")


@step("rejections that take replies are found, drafted and learned from")
def _():
    def mail(n, who, sender, **more):
        return json.dumps({"message_id": f"19b2f0c4a7d31e{n:02d}", "thread_id": f"19b2f0c4a7d31e{n:02d}", "date": more.pop("date", datetime.now().strftime("%Y-%m-%dT%H:%M:%SZ")),
                           "from": sender, "subject": f"Your application to {who}", "snippet": f"Thank you for applying to {who} as a Data Analyst. We have decided to move forward with others.",
                           "classification": "rejection", "company": who, "role": "Data Analyst", "confidence": 0.9, "classifier": "agent:extract-v1", **more})
    def sync(name, *lines):
        rid = str(json.loads(run("scripts/gmail_sync.py", "start", "--mode", "backfill", "--after", "2026-01-01"))["run_id"])
        (W / name).write_text("\n".join(lines), encoding="utf-8")
        run("scripts/gmail_sync.py", "ingest", "--run", rid, name)
        run("scripts/gmail_sync.py", "finish", "--run", rid)
    sync("m1.jsonl", mail(10, "Harborlight", "Sam Lee <sam@harborlight.example>"), mail(11, "Quillworks", "Quillworks <no-reply@quillworks.example>"),
         mail(12, "Fernbank", "Fernbank <fernbank@myworkday.com>"), mail(13, "Oakline", "Oakline <no-reply@greenhouse-mail.io>", reply_to="Careers <careers@oakline.example>"),
         mail(14, "Tidewell", "Ana <ana@tidewell.example>", replies_refused=True))
    out = run("scripts/rejection_replies.py", "list")
    need("sam@harborlight.example" in out and "careers@oakline.example" in out, "a rejection that takes replies was missed: " + out)
    need(not any(w in out for w in ("Quillworks", "Fernbank", "Tidewell")), "an address nobody reads was listed: " + out)
    ids = {r["company"]: str(r["application_id"]) for r in json.loads(run("scripts/cw.py", "--json", "sql", "select application_id, company from career.v_rejection_replies"))}
    (W / "ask.txt").write_text("Hi Sam, was there one thing that would have made it stronger?", encoding="utf-8")
    need("nobody reads" in run("scripts/rejection_replies.py", "draft", ids["Quillworks"], "--message-file", "ask.txt", ok=False), "drafted to a no-reply address")
    need("no draft" in run("scripts/rejection_replies.py", "sent", ids["Harborlight"], ok=False), "recorded a message that was never drafted")
    need("Not sent" in run("scripts/rejection_replies.py", "draft", ids["Harborlight"], "--message-file", "ask.txt"), "draft")
    need("Read the reply drafted to Harborlight" in get("/insights")[1].replace("<!-- -->", "") and "Draft, not sent" in get("/insights")[1], "the draft is not on the dashboard")
    run("scripts/rejection_replies.py", "draft", ids["Oakline"], "--message-file", "ask.txt")
    run("scripts/rejection_replies.py", "discard", ids["Oakline"])
    run("scripts/rejection_replies.py", "skip", ids["Oakline"], "--why", "not now")
    need("Oakline" not in run("scripts/rejection_replies.py", "list"), "a skipped rejection came back")
    run("scripts/rejection_replies.py", "sent", ids["Harborlight"])
    sync("m2.jsonl", json.dumps({**json.loads(mail(20, "Harborlight", "Sam Lee <sam@harborlight.example>")), "thread_id": "19b2f0c4a7d31e10",
                                 "date": (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ"), "classification": "status_update"}))
    run("scripts/rejection_replies.py", "feedback", ids["Harborlight"], "--area", "portfolio", "--theme", "Your role", "--phrase", "hard to see your role", "--change", "Open each case study with my role")
    page = get("/insights")[1]
    need("They answered" in page and "hard to see your role" in page, "the answer is not on the dashboard")
    need("portfolio" in run("scripts/rejection_replies.py", "summary"), "summary")


@step("every dashboard page opens")
def _():
    pages = ["/", "/jobs", "/queue", "/applications", "/account-leads", "/leads", "/linkedin", "/easy-apply", "/resumes", "/insights", "/analytics", "/study",
             "/profile", "/integrations", "/settings"]
    for p in pages:
        try:
            get(p)
        except OSError as err:
            raise RuntimeError(f"{p}: {err}")
    need("Brightwater" in get("/")[1], "the interview is missing on Overview")
    need("Société Générique" in get("/account-leads")[1], "the lead is missing")
    profile = get("/profile")[1]
    need("High school diploma" in profile and "2022" in profile and "Jan 2022" not in profile, "a date with only a year")
    return f"{len(pages)} pages"


@step("the job feed skips other regions and jobs that ask for too much")
def _():
    (W / "match.py").write_text("""import sys
sys.path.insert(0, "scripts")
import job_discovery as d
from resume import headline
cfg = {**d.load_config(), "titles": ["support"], "max_years_required": 2}
def ok(title, loc, text=""):
    return d.match({"title": title, "location": loc, "text": text, "posted": None}, cfg) is not None
assert ok("Support", "Remote") and ok("Support", "Remote, Indiana") and ok("Support", "Remote", "2-4 years of support experience")
assert not ok("Support (APAC)", "Remote") and not ok("Support", "-REMOTE, AU-") and not ok("Support", "Remote - India")
assert not ok("Support", "Remote", "Proven support experience (3+ years): you know the tools")
assert headline("IT support specialist") == headline("it support specialist") == "IT Support Specialist"
""", encoding="utf-8")
    run("match.py")


@step("the job feed reads a live job board")
def _():
    out = run("scripts/job_discovery.py", "run", "--board", "stripe", "--dry-run")
    return out.splitlines()[-1][:120]


@step("a backup is saved")
def _():
    return run("scripts/workspace.py", "backup")


@step("the dashboard and database stop and start again")
def _():
    out = run("scripts/workspace.py", "stop")
    need(out.count("stopped") == 2, out)
    need("running at" in run("scripts/workspace.py", "start"), "did not start again")
    need("Brightwater" in get("/")[1], "records were lost")


@step("schedules can be previewed")
def _():
    need("run-feed" in run("scripts/schedule.py", "install", "--feed", "08:00", "13:00", "--at-login", "--dry-run"), "no preview")
    run("scripts/settings.py", "set", "gmail_schedule", "08:15", "17:00")
    need('"17:00"' in run("scripts/settings.py", "show"), "times were not saved")
    need("always presses submit" in run("scripts/settings.py", "set", "apply_mode", '"submit"', ok=False), "a submit setting was accepted")
    need("apply_mode" not in run("scripts/settings.py", "show"), "a submit setting was saved")


if "--schedule" in sys.argv:
    @step("schedules are added and removed")
    def _():
        run("scripts/schedule.py", "install", "--feed", "08:00", "13:00", "--at-login")
        on = run("scripts/schedule.py", "status")
        need("feed: scheduled" in on and "login: scheduled" in on, on)
        run("scripts/schedule.py", "remove")
        need("nothing scheduled" in run("scripts/schedule.py", "status"), "still scheduled")
        if os.name == "nt":  # the hidden runner that Task Scheduler calls
            run("scripts/schedule.py", "quiet", "scripts/workspace.py", "status")
            need("running" in next((W / "data" / "logs").glob("schedule-*.log")).read_text(encoding="utf-8"), "no log")

run("scripts/workspace.py", "stop", ok=False)
if not failed:
    shutil.rmtree(HOME, ignore_errors=True)
print(f"\n{'all steps passed' if not failed else 'FAILED: ' + ', '.join(failed)}" + ("" if not failed else f"\nleft for a look: {W}"))
sys.exit(1 if failed else 0)
