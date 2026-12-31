#!/usr/bin/env python3
"""One-page resume and cover letter PDFs, built from config/profile.json.

  python3 scripts/resume.py build LABEL [--spec FILE.json] [--iteration CODE] [--parent LABEL]
                                  [--posting ID] [--note "what changed"]
  python3 scripts/resume.py letter LABEL BODY.txt      # paragraphs separated by blank lines

`build` writes a PDF and its text to resumes/LABEL/. With --iteration it also stores them as a
new version (cw.py new-version), so the exact file sent to each company is kept. An existing label
is never overwritten.

A spec tailors the base resume to one job. Every field is optional:
  title        the line under the name
  summary      a rewritten summary, true to the profile
  experience   {"acme": "@2,1"} keeps those bullets in that order; {"acme": ["...", "..."]} rewrites them;
               {"acme": false} leaves the role out
  skills       {"Tools": ["SQL", "Python"]}
  file_name    the PDF's own name, for example Alex_Rivera_Resume

Only state facts that are in the profile. Needs Google Chrome, Chromium or Microsoft Edge to print.
"""
import argparse, html, json, os, platform, re, shutil, subprocess, sys, tempfile, unicodedata
from datetime import date
from pathlib import Path
from cwlib import ROOT, relative, settings

OUT = ROOT / "resumes"
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
PROGRAMS = [os.environ[k] for k in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData") if os.environ.get(k)]
BROWSERS = [os.path.join(p, *b) for b in (("Google", "Chrome", "Application", "chrome.exe"), ("Chromium", "Application", "chrome.exe"),
                                          ("Microsoft", "Edge", "Application", "msedge.exe")) for p in PROGRAMS] + ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]
e = html.escape

CSS = """
@page { size: letter; margin: 0 }
* { margin: 0; padding: 0; box-sizing: border-box }
body { --b: 10.5pt; --lh: 1.32; --g: 9pt; --m: 42pt; width: 612pt; padding: var(--m); font: var(--b)/var(--lh) Helvetica, Arial, "Liberation Sans", sans-serif;
       color: #1a1a1a; font-variant-ligatures: none; font-kerning: none }
h1 { font-size: 22pt; line-height: 1.1 } h2 { font-size: calc(var(--b) + 1.5pt); margin-bottom: 2pt; border-bottom: .5pt solid #bbb }
.sub { font-weight: 700 } a { color: inherit; text-decoration: none } section { margin-top: var(--g) }
.item + .item { margin-top: calc(var(--g) * .7) } .row { display: flex; justify-content: space-between; gap: 12pt } .row b + span, .date { white-space: nowrap }
ul { padding-left: 12pt } p, li { text-wrap: pretty }
"""
# Steps text size, then spacing, down until the content fits one page.
FIT = """
const B = document.body, C = document.getElementById('c'), page = 792 * 96 / 72;
let fit = 'overflow';
for (const [b, lh, g, m] of [[10.5,1.32,9,42],[10.5,1.26,8,38],[10,1.28,8,38],[10,1.22,7,34],[9.5,1.24,7,34],[9.5,1.18,6,30],[9,1.2,6,30],[9,1.14,5,28]]) {
  for (const [k, v] of [['--b', b + 'pt'], ['--lh', lh], ['--g', g + 'pt'], ['--m', m + 'pt']]) B.style.setProperty(k, v);
  if (C.getBoundingClientRect().height <= page - 2 * m * 96 / 72) { fit = b + 'pt'; break; }
}
B.dataset.fit = fit;
"""


def browser():
    for b in BROWSERS:
        found = b if Path(b).exists() else shutil.which(b)
        if found:
            return found
    sys.exit("Printing a PDF needs Google Chrome, Chromium or Microsoft Edge.")


def month(s):
    if s and len(s) == 4:  # the resume gave only a year
        return s
    return f"{MONTHS[int(s[5:7]) - 1]} {s[:4]}" if s else "Present"


SHORT = {"it", "ui", "ux", "qa", "hr", "ai", "ml", "bi", "pr", "seo", "sre", "crm", "erp"}


def headline(role):
    """'IT support specialist' and 'it support specialist' both become 'IT Support Specialist'."""
    return " ".join(w if w != w.lower() else w.upper() if w in SHORT else w[:1].upper() + w[1:] for w in role.split())


def dates(r):
    return f"{month(r['start'])} - {month(r.get('end'))}" if r.get("start") else (month(r["end"]) if r.get("end") else "")


def bullets(r, change):
    base = r.get("bullets") or ([r["description"]] if r.get("description") else [])
    if isinstance(change, list):
        return change
    if isinstance(change, str) and change.startswith("@"):
        try:
            return [base[int(i) - 1] for i in change[1:].split(",")]
        except (IndexError, ValueError):
            sys.exit(f"{r['key']}: {change} does not match its {len(base)} bullets")
    return base


def resume_html(me, prof, spec):
    contact = " | ".join(x for x in [", ".join(v for v in (me.get("city"), me.get("region")) if v), me.get("phone"), me["email"]] if x)
    links = " | ".join(f'<a href="{e(u)}">{e(re.sub(r"^https?://(www[.])?", "", u).rstrip("/"))}</a>'
                       for u in (me.get("portfolio"), me.get("linkedin")) if u)
    out = [f'<h1>{e(me["name"])}</h1><p class="sub">{e(spec.get("title") or headline(me["role_noun"]))}</p><p>{e(contact)}</p><p>{links}</p>']
    summary = spec.get("summary", prof.get("summary"))
    if summary:
        out.append(f"<section><h2>Summary</h2><p>{e(summary)}</p></section>")
    change = spec.get("experience") or {}
    unknown = set(change) - {r["key"] for r in prof.get("experience") or []}
    if unknown:
        sys.exit("the spec names roles that are not in the profile: " + ", ".join(sorted(unknown)))
    for head, want in (("Experience", True), ("Projects", False)):
        items = []
        for r in prof.get("experience") or []:
            if ((r.get("kind") or "employment") == "employment") != want or change.get(r["key"]) is False:
                continue
            place = " | ".join(e(x) for x in (r["organization"], r.get("location")) if x)
            items.append(f'<div class="item"><p class="row"><b>{e(r["title"])}</b><span>{dates(r)}</span></p><p>{place}</p><ul>'
                         + "".join(f"<li>{e(b)}</li>" for b in bullets(r, change.get(r["key"]))) + "</ul></div>")
        if items:
            out.append(f"<section><h2>{head}</h2>{''.join(items)}</section>")
    if prof.get("education"):
        out.append("<section><h2>Education</h2>" + "".join(
            f'<div class="item"><p class="row"><b>{e(r.get("institution") or r["degree"])}</b><span>{dates(r)}</span></p>{"<p>" + e(r["degree"]) + "</p>" if r.get("institution") else ""}</div>'
            for r in prof["education"]) + "</section>")
    if prof.get("certifications"):
        out.append("<section><h2>Certifications</h2>" + "".join(
            f'<p>{e(", ".join(x for x in (r["name"], r.get("issuer")) if x))}{" (in progress)" if r.get("in_progress") else ""}</p>' for r in prof["certifications"]) + "</section>")
    skills = spec.get("skills") or prof.get("skills") or {}
    if skills:
        out.append("<section><h2>Skills</h2>" + "".join(f"<p><b>{e(k)}:</b> {e(', '.join(v))}</p>" for k, v in skills.items()) + "</section>")
    return "".join(out)


def print_pdf(title, body, pdf, script=""):
    """Print to `pdf` and return the text size that fitted, or 'overflow'."""
    doc = (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{e(title)}</title><style>{CSS}</style></head>'
           f'<body><main id="c">{body}</main><script>{script}</script></body></html>')
    flags = ["--headless=new", "--disable-gpu", "--no-first-run"]
    # Inside the workspace, because Chromium from Ubuntu's app store cannot read the system's temporary folder.
    (ROOT / "data").mkdir(exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="print-", dir=ROOT / "data")
    try:
        page = Path(tmp) / "page.html"
        page.write_text(doc, encoding="utf-8")
        exe, prof = browser(), f"--user-data-dir={tmp}/profile"
        subprocess.run([exe, *flags, prof, "--no-pdf-header-footer", f"--print-to-pdf={pdf}", page.as_uri()], check=True, capture_output=True, timeout=90)
        dom = subprocess.run([exe, *flags, prof, "--dump-dom", page.as_uri()], capture_output=True, timeout=90).stdout.decode("utf-8", "replace")
    finally:  # Windows can hold the browser's files for a moment; leaving them behind is harmless
        shutil.rmtree(tmp, ignore_errors=True)
    m = re.search(r'data-fit="([^"]*)"', dom)
    return m.group(1) if m else "unknown"


def pdf_text(pdf):
    """(pages, text) as a resume scanner would read them; text is None without a reader."""
    reader = shutil.which("pdftotext") or next((r for p in PROGRAMS if os.path.exists(r := os.path.join(p, "Git", "mingw64", "bin", "pdftotext.exe"))), None)
    if reader:  # Git for Windows brings its own copy
        t = subprocess.run([reader, "-layout", "-enc", "UTF-8", str(pdf), "-"], capture_output=True).stdout.decode("utf-8", "replace").replace("\r\n", "\n")
        return t.count("\f"), t.replace("\f", "\n")
    if platform.system() == "Darwin":
        js = ("ObjC.import('PDFKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));"
              "return d.pageCount+'\\n'+ObjC.unwrap(d.string)}")
        t = subprocess.run(["osascript", "-l", "JavaScript", "-e", js, str(pdf)], capture_output=True, text=True).stdout
        n, _, text = t.partition("\n")
        if n.isdigit():
            return int(n), text
    return len(re.findall(rb"/Type\s*/Page\b(?!s)", pdf.read_bytes())), None


def plain(name):
    """A file name every system accepts: Zoë Łukasz becomes Zoe_Lukasz."""
    name = name.translate(str.maketrans({"ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D", "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ı": "i"}))
    name = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c))
    return re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_") or "My"


def safe_label(s):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", s):
        sys.exit("a label uses letters, numbers, dots, dashes and underscores")
    return s


def build(a):
    me, prof = settings(), json.loads((ROOT / "config" / "profile.json").read_text(encoding="utf-8-sig"))
    spec = json.loads(Path(a.spec).read_text(encoding="utf-8-sig")) if a.spec else {}
    folder = OUT / safe_label(a.label)
    if folder.exists():
        sys.exit(f"resumes/{a.label} already exists. Versions are never overwritten; use a new label.")
    folder.mkdir(parents=True)
    pdf = folder / (safe_label(spec.get("file_name") or plain(me["name"]) + "_Resume") + ".pdf")
    fit = print_pdf(f"{me['name']} Resume", resume_html(me, prof, spec), pdf, FIT)
    pages, text = pdf_text(pdf)
    problems = []
    if fit == "overflow" or pages != 1:
        problems.append("does not fit one page: drop or shorten bullets in the spec")
    if text is not None:
        flat = re.sub(r"\s+", " ", text)
        problems += [f"missing from the text: {w}" for w in (me["name"], me["email"]) if w not in flat]
    if problems:
        shutil.rmtree(folder)
        sys.exit("not saved: " + "; ".join(problems))
    txt = pdf.with_suffix(".txt")
    txt.write_text(text if text is not None else re.sub(r"<[^>]+>", "\n", resume_html(me, prof, spec)), encoding="utf-8")
    (folder / "spec.json").write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    print(f"{relative(pdf)}: one page at {fit}" + ("" if text is not None else " (text not checked: install pdftotext)"))
    if a.iteration:
        cmd = [sys.executable, str(ROOT / "scripts" / "cw.py"), "new-version", a.iteration, a.label, "--pdf", str(pdf), "--txt", str(txt)]
        for flag, v in (("--parent", a.parent), ("--posting", a.posting), ("--note", a.note)):
            if v:
                cmd += [flag, v]
        if subprocess.run(cmd).returncode:
            shutil.rmtree(folder)
            sys.exit(1)


def letter(a):
    me = settings()
    paras = [p.strip() for p in Path(a.body).read_text(encoding="utf-8").strip().split("\n\n") if p.strip()]
    contact = " | ".join(x for x in (me.get("city"), me.get("phone"), me["email"], me.get("portfolio")) if x)
    d = date.today()
    body = (f'<h1>{e(me["name"])}</h1><p>{e(contact)}</p><section><p>{d.strftime("%B")} {d.day}, {d.year}</p></section>'
            + "".join(f"<section><p>{e(p)}</p></section>" for p in paras) + f'<section><p>{e(me["name"])}</p></section>')
    folder = OUT / "letters"
    folder.mkdir(parents=True, exist_ok=True)
    pdf = folder / f"{safe_label(a.label)}.pdf"
    print_pdf(f"{me['name']} Cover Letter", body, pdf, FIT)
    print(f"{relative(pdf)}: {pdf_text(pdf)[0]} page(s)")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("build"); x.add_argument("label")
    for f in ("--spec", "--iteration", "--parent", "--posting", "--note"):
        x.add_argument(f)
    x.set_defaults(f=build)
    x = s.add_parser("letter"); x.add_argument("label"); x.add_argument("body"); x.set_defaults(f=letter)
    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
