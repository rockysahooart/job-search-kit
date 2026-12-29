#!/usr/bin/env python3
"""Set up the workspace. Safe to run again: it keeps what already exists.

  python3 scripts/setup.py check      # what is installed, what is missing
  python3 scripts/setup.py resume FILE   # required first: the user's own resume
  python3 scripts/setup.py local      # a private database on this computer, then the tables
  python3 scripts/setup.py web        # install and build the dashboard
  python3 scripts/setup.py password   # the USER runs this in their own terminal
  python3 scripts/setup.py cloud --ref REF --host HOST   # Supabase instead (see docs/cloud.md)

Local mode needs PostgreSQL 14+ and Node.js 20+. The database listens on
127.0.0.1 only and lives in data/postgres.
"""
import argparse, base64, getpass, hashlib, hmac, os, platform, secrets, shutil, socket, subprocess, sys, tempfile
import urllib.error, urllib.request
from pathlib import Path
import cwlib
from cwlib import ROOT, upsert_env

ENV, WEB_ENV = ROOT / ".env", ROOT / "web" / ".env.local"
PGDATA = ROOT / "data" / "postgres"
ORIGINAL = ROOT / "data" / "private" / "resume"
RESUME_TYPES = {".pdf", ".docx", ".doc", ".odt", ".rtf", ".txt", ".md"}
TMPL = ROOT / "supabase" / "bootstrap.sql.tmpl"
ROLES = {"career_owner": "CAREER_OWNER_PASSWORD", "career_app": "CAREER_APP_PASSWORD",
         "career_reader": "CAREER_READER_PASSWORD"}
WINDOWS = os.name == "nt"
EXE = ".exe" if WINDOWS else ""
PG_PROGRAMS = ("initdb", "pg_ctl", "postgres", "psql", "pg_dump")
PG_DIRS = (["/opt/homebrew/opt", "/usr/local/opt", "/usr/lib/postgresql", "/Applications/Postgres.app/Contents/Versions"] if not WINDOWS
           else [os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "PostgreSQL"),
                 os.path.join(os.path.expanduser("~"), "scoop", "apps", "postgresql")])
INSTALL = {"Darwin": ("brew install postgresql@16", "brew install node"),
           "Windows": ('winget install PostgreSQL.PostgreSQL.16 --source winget --override "--mode unattended --unattendedmodeui none --extract-only 1"', "winget install OpenJS.NodeJS.LTS --source winget")}


def read_env(path=ENV):
    out = {}
    if path.exists():
        for line in path.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip()
    return out


def pg_bin():
    """The newest folder with a complete PostgreSQL. Homebrew's libpq has only some of the programs."""
    found = []
    for base in PG_DIRS:
        for p in Path(base).glob("*/bin") if Path(base).is_dir() else []:
            if all((p / (x + EXE)).exists() for x in PG_PROGRAMS):
                found.append(p.resolve())
    if shutil.which("initdb"):
        p = Path(shutil.which("initdb")).resolve().parent
        if all((p / (x + EXE)).exists() for x in PG_PROGRAMS):
            found.append(p)

    def version(p):
        out = subprocess.run([str(p / "initdb"), "--version"], capture_output=True, text=True).stdout
        digits = "".join(c if c.isdigit() else " " for c in out).split()
        return int(digits[0]) if digits else 0

    ok = [(version(p), p) for p in dict.fromkeys(found)]
    ok = [x for x in ok if x[0] >= 14]
    return max(ok)[1] if ok else None


def node_ok():
    exe = shutil.which("node")
    if not exe:
        return None
    v = subprocess.run([exe, "--version"], capture_output=True, text=True).stdout.strip()
    return v if int(v.lstrip("v").split(".")[0]) >= 20 else None


def folder_ok():
    if "'" in str(ROOT) or '"' in str(ROOT):
        sys.exit(f"The dashboard cannot be built in a folder with a quote mark in its path:\n  {ROOT}\nMove the workspace somewhere else and run this again.")
    if not WINDOWS:
        try:
            ROOT.chmod(0o700)  # other accounts on this computer cannot look inside
        except OSError:
            sys.exit(f"Folder      BLOCKED: can't change {ROOT}\n"
                     "If your agent runs commands in a sandbox, allow this folder or approve the command, then try again.")


def access():
    """What the agent itself may do here. Sandboxed agents often block all three."""
    found = {}
    try:
        with tempfile.TemporaryFile(dir=ROOT):
            found["Folder"] = "ok"
    except OSError:
        found["Folder"] = "BLOCKED: can't write to this folder"
    try:
        with socket.create_server(("127.0.0.1", 0)) as s, socket.create_connection(s.getsockname(), 5):
            found["Localhost"] = "ok"
    except OSError:
        found["Localhost"] = "BLOCKED: the database and dashboard run on 127.0.0.1"
    try:
        urllib.request.urlopen("https://boards-api.greenhouse.io/v1/boards/gitlab", timeout=15).close()
        found["Internet"] = "ok"
    except urllib.error.HTTPError:
        found["Internet"] = "ok"
    except OSError as e:
        found["Internet"] = f"BLOCKED: can't reach a job board ({getattr(e, 'reason', e)})"
    return found


def original_resume():
    """The resume the user gave, kept privately. Nothing is built without it."""
    found = sorted(p for p in ORIGINAL.glob("*") if p.is_file() and p.stat().st_size) if ORIGINAL.is_dir() else []
    return found[0] if found else None


def resume(a):
    src = Path(a.file).expanduser()
    if not src.is_file():
        sys.exit(f"There is no file at {src}. Ask the user for their current resume.")
    if src.suffix.lower() not in RESUME_TYPES:
        sys.exit("Use one of these file types: " + ", ".join(sorted(RESUME_TYPES)))
    data = src.read_bytes()
    if len(data.strip()) < 300 or (src.suffix.lower() == ".pdf" and b"%PDF-" not in data[:1024]):
        sys.exit("That file is empty, too short or damaged. Ask the user for their full resume.")
    folder_ok()
    ORIGINAL.mkdir(parents=True, exist_ok=True)
    keep = ORIGINAL / ("resume" + src.suffix.lower())
    for old in ORIGINAL.glob("*"):
        if old.is_file() and old.resolve() != src.resolve():
            old.unlink()
    if keep.resolve() != src.resolve():
        keep.write_bytes(data)
    if not WINDOWS:
        ORIGINAL.chmod(0o700)
        keep.chmod(0o600)
    print("Resume saved privately in this workspace. Next: read it, then write config/profile.json and config/settings.json from it.")


def need_resume():
    """Stops the setup until the user has shared their resume. An existing workspace carries on."""
    if read_env().get("CAREER_DB_HOST"):
        return
    if not original_resume():
        sys.exit("STOP: there is no resume yet, so nothing was built.\n"
                 "Ask the user for their current resume, then run: python3 scripts/setup.py resume FILE\n"
                 "If they pasted it, save their exact words to a .txt file first. Never write one for them.")
    mine, example = ROOT / "config" / "profile.json", ROOT / "config" / "profile.example.json"
    if not mine.exists() or mine.read_bytes().strip() == example.read_bytes().strip():
        sys.exit("STOP: config/profile.json is missing or still has the example person in it, so nothing was built.\n"
                 "Fill it in from the user's own resume, then run this again.")


def check(_=None):
    folder_ok()
    can = access()
    for k, v in can.items():
        print(f"{k:<12}{v}")
    blocked = any(v != "ok" for v in can.values())
    if blocked:
        print("If your agent runs commands in a sandbox, allow this access or approve the command, then check again.")
    pg, node = pg_bin(), node_ok()
    get_pg, get_node = INSTALL.get(platform.system(), ("sudo apt install postgresql", "https://nodejs.org"))
    print(f"Python      {platform.python_version()}")
    print(f"PostgreSQL  {pg or 'MISSING (' + get_pg + ')'}")
    print(f"Node.js     {node or 'MISSING or older than 20 (' + get_node + ')'}")
    print(f"Resume      {'saved' if original_resume() else 'NOT SHARED YET: ask the user for it before you install or build anything'}")
    print(f"Database    {'created' if (PGDATA / 'PG_VERSION').exists() else 'not created yet'}")
    print(f"Settings    {'found' if cwlib.SETTINGS.exists() else 'config/settings.json not written yet'}")
    print(f"Dashboard   {'built' if (ROOT / 'web' / '.next' / 'BUILD_ID').exists() else 'not built yet'}")
    if WINDOWS and not (pg and node):
        print("After installing, open a new terminal so Windows can find the programs.")
    return 0 if pg and node and not blocked else 1


def scram_verifier(password, iterations=4096):
    salt = secrets.token_bytes(16)
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
    b64 = lambda b: base64.b64encode(b).decode()
    return f"SCRAM-SHA-256${iterations}:{b64(salt)}${b64(hashlib.sha256(client_key).digest())}:{b64(server_key)}"


def role_passwords():
    have = read_env()
    new = {k: have.get(k) or secrets.token_urlsafe(32) for k in ROLES.values()}
    upsert_env(ENV, new)
    return new


def bootstrap_sql(passwords):
    sql = TMPL.read_text()
    for role, key in ROLES.items():
        sql = sql.replace("{{" + role + "}}", scram_verifier(passwords[key]))
    return sql


def web_env(e):
    have = read_env(WEB_ENV)
    upsert_env(WEB_ENV, {
        **{k: e[k] for k in ("CAREER_DB_HOST", "CAREER_DB_NAME", "CAREER_DB_SSL", "CAREER_READER_PASSWORD")},
        "CAREER_DB_PORT": e.get("CAREER_DB_WEB_PORT") or e["CAREER_DB_PORT"],
        "CAREER_DB_USER_SUFFIX": e.get("CAREER_DB_USER_SUFFIX", ""),
        "CAREER_LOCAL": "1" if e["CAREER_DB_SSL"] == "disable" else "0",
        "GATE_SECRET": have.get("GATE_SECRET") or secrets.token_urlsafe(48),
    })


def local(a):
    folder_ok()
    need_resume()
    bindir = pg_bin()
    if not bindir:
        check()
        sys.exit("\nInstall PostgreSQL first.")
    e = read_env()
    if e.get("CAREER_DB_SSL") == "require":
        sys.exit("This workspace already uses a cloud database (.env). Nothing changed.")
    if not (PGDATA / "PG_VERSION").exists():
        super_pw = secrets.token_urlsafe(32)
        PGDATA.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", delete=False) as f:
            f.write(super_pw)
        try:
            subprocess.run([str(bindir / "initdb"), "-D", str(PGDATA), "-U", "postgres", "-E", "UTF8", "--locale=C",
                            "--auth=scram-sha-256", f"--pwfile={f.name}"], check=True, capture_output=True, text=True)
        except subprocess.CalledProcessError as err:
            sys.exit("could not create the database:\n" + err.stderr)
        finally:
            os.unlink(f.name)
        with open(PGDATA / "postgresql.conf", "a") as f:
            f.write(f"\n# job search workspace\nlisten_addresses = '127.0.0.1'\nport = {a.port}\n"
                    "unix_socket_directories = ''\nmax_connections = 30\n")
        upsert_env(ENV, {"CAREER_DB_HOST": "127.0.0.1", "CAREER_DB_PORT": str(a.port), "CAREER_DB_NAME": "postgres",
                         "CAREER_DB_SSL": "disable", "CAREER_DB_USER_SUFFIX": "", "CAREER_PG_BIN": str(bindir),
                         "CAREER_PSQL": str(bindir / ("psql" + EXE)), "CAREER_SUPERUSER_PASSWORD": super_pw})
        print("private database created in data/postgres")
    import workspace
    workspace.start_db()
    e = read_env()
    # Supabase provides these; a plain PostgreSQL does not.
    pre = """
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists extensions;
"""
    r = subprocess.run([e["CAREER_PSQL"], f"host=127.0.0.1 port={e['CAREER_DB_PORT']} dbname=postgres user=postgres sslmode=disable",
                        "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"], input=pre + bootstrap_sql(role_passwords()), text=True,
                       capture_output=True, env=dict(os.environ, PGPASSWORD=e["CAREER_SUPERUSER_PASSWORD"]))
    if r.returncode:
        sys.exit("could not create the database roles:\n" + r.stderr)
    web_env(read_env())
    import migrate
    sys.argv = ["migrate.py"]
    migrate.main()
    print("database ready")


def cloud(a):
    need_resume()
    pw = role_passwords()
    upsert_env(ENV, {"CAREER_DB_HOST": a.host, "CAREER_DB_PORT": "5432", "CAREER_DB_WEB_PORT": "6543", "CAREER_DB_NAME": "postgres",
                     "CAREER_DB_SSL": "require", "CAREER_DB_USER_SUFFIX": f".{a.ref}"})
    web_env(read_env())
    out = ROOT / "data" / "private" / "bootstrap.sql"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(bootstrap_sql(pw))
    out.chmod(0o600)
    print("Paste data/private/bootstrap.sql into the Supabase SQL editor and run it once, then delete the file.")
    print("After that: python3 scripts/migrate.py")


def password(_):
    if not sys.stdin.isatty():
        sys.exit("The user runs this in their own terminal, so the password is never shared with an agent.")
    pw = getpass.getpass("New dashboard password (8+ characters): ")
    if len(pw) < 8:
        sys.exit("Use at least 8 characters.")
    if pw != getpass.getpass("Again: "):
        sys.exit("They did not match.")
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 210_000).hex()
    upsert_env(WEB_ENV, {"SITE_PASSWORD_HASH": f"{salt}:{digest}"})
    print("Saved. Restart the dashboard: python3 scripts/workspace.py restart")


def web(_):
    folder_ok()
    need_resume()
    npm = shutil.which("npm")
    if not npm:
        sys.exit("npm is missing; install Node.js 20 or newer")
    env = dict(os.environ, NEXT_TELEMETRY_DISABLED="1")
    for cmd in (["ci", "--no-audit", "--no-fund"], ["run", "build"]):
        print("npm " + " ".join(cmd))
        subprocess.run([npm, *cmd], cwd=ROOT / "web", check=True, env=env)
    upsert_env(ENV, {"CAREER_NODE": shutil.which("node") or ""})  # scheduled jobs look for programs in fewer places
    print("dashboard built")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    s.add_parser("check").set_defaults(f=check)
    x = s.add_parser("resume"); x.add_argument("file"); x.set_defaults(f=resume)
    x = s.add_parser("local"); x.add_argument("--port", type=int, default=54329); x.set_defaults(f=local)
    x = s.add_parser("cloud"); x.add_argument("--ref", required=True); x.add_argument("--host", required=True); x.set_defaults(f=cloud)
    s.add_parser("web").set_defaults(f=web)
    s.add_parser("password").set_defaults(f=password)
    a = p.parse_args()
    sys.exit(a.f(a) or 0)


if __name__ == "__main__":
    main()
