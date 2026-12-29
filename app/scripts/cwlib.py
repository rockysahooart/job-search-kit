"""Shared helpers: settings, .env loading and psql access. Standard library only.

Every database call goes through `psql` with the password in the child
process environment (PGPASSWORD), never on the command line or in a URL.
Roles:
  owner  -> career_owner  (migrations only)
  app    -> career_app    (scripts that write)
  reader -> career_reader (questions, reports)

Connection settings (.env, written by scripts/setup.py):
  CAREER_DB_HOST, CAREER_DB_PORT, CAREER_DB_NAME
  CAREER_DB_SSL          disable (this computer) or require (cloud)
  CAREER_DB_USER_SUFFIX  empty here; ".<project ref>" on Supabase's pooler
"""
import json, os, secrets, subprocess, sys
from pathlib import Path

# Windows reads and writes text in an older encoding by default, which breaks names such as
# "Zoë". Every script imports this file first, so start the script again in UTF-8 mode.
if os.name == "nt" and not sys.flags.utf8_mode and os.path.isfile(sys.argv[0]):
    sys.exit(subprocess.run([sys.executable, *sys.argv], env=dict(os.environ, PYTHONUTF8="1")).returncode)

ROOT = Path(__file__).resolve().parent.parent
SETTINGS = ROOT / "config" / "settings.json"

ROLE_KEYS = {"owner": ("career_owner", "CAREER_OWNER_PASSWORD"),
             "app": ("career_app", "CAREER_APP_PASSWORD"),
             "reader": ("career_reader", "CAREER_READER_PASSWORD")}


def settings():
    """config/settings.json: who the user is and what they are looking for."""
    if not SETTINGS.exists():
        sys.exit("Missing config/settings.json. Copy config/settings.example.json and fill it in.")
    return json.loads(SETTINGS.read_text(encoding="utf-8-sig"))


def env():
    """Settings from .env, or from CAREER_* environment variables when there is no .env."""
    p = ROOT / ".env"
    if not p.exists():
        out = {k: v for k, v in os.environ.items() if k.startswith("CAREER_") and v}
        if "CAREER_DB_HOST" not in out:
            sys.exit("Missing .env. Run: python3 scripts/setup.py local")
        return out
    out = {}
    for line in p.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def upsert_env(path, values):
    """Set keys in an env file and keep the rest. The file is readable by its owner only."""
    lines = path.read_text().splitlines() if path.exists() else []
    keep = [l for l in lines if l.split("=", 1)[0].strip() not in values]
    path.touch(mode=0o600)
    path.chmod(0o600)
    path.write_text("\n".join(keep + [f"{k}={v}" for k, v in values.items()]) + "\n")


def _conn(role):
    e = env()
    user, key = ROLE_KEYS[role]
    if key not in e:
        sys.exit(f"{key} missing from .env")
    dsn = (f"host={e['CAREER_DB_HOST']} port={e.get('CAREER_DB_PORT', '5432')} "
           f"dbname={e.get('CAREER_DB_NAME', 'postgres')} user={user}{e.get('CAREER_DB_USER_SUFFIX', '')} "
           f"sslmode={e.get('CAREER_DB_SSL', 'require')} connect_timeout=15 application_name=job-search")
    zone = settings().get("timezone") if SETTINGS.exists() else None
    child = dict(os.environ, PGPASSWORD=e[key], PGTZ=zone or "UTC", PGCLIENTENCODING="UTF8")
    return e.get("CAREER_PSQL", "psql"), dsn, child


def psql(sql=None, role="reader", file=None, args=(), check=True, capture=True):
    """Run SQL (string or file). Returns stdout. Raises on error when check."""
    exe, dsn, child = _conn(role)
    cmd = [exe, dsn, "-X", "-q", "-v", "ON_ERROR_STOP=1", *args]
    if file:
        cmd += ["-f", str(file)]
        stdin = None
    else:
        cmd += ["-f", "-"]
        stdin = sql
    # Bytes, not text: Windows would turn every line break in the data into two characters.
    r = subprocess.run(cmd, input=None if stdin is None else stdin.encode(), capture_output=capture, env=child)

    def text(b):
        s = (b or b"").decode("utf-8", "replace")
        return s.replace("\r\n", "\n") if os.name == "nt" else s

    if check and r.returncode != 0:
        raise RuntimeError(text(r.stderr).strip() or f"psql exited {r.returncode}")
    return text(r.stdout) if capture else ""


def relative(path):
    """A path inside the workspace, written the same way on every system."""
    p = Path(path)
    try:
        return p.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return p.as_posix()


def dollar(payload: str) -> str:
    """Dollar-quote an arbitrary string safely for inline SQL."""
    while True:
        tag = "$cw" + secrets.token_hex(6) + "$"
        if tag not in payload:
            return f"{tag}{payload}{tag}"


def query_json(sql, role="reader"):
    """Run a SELECT and return a list of dicts."""
    body = sql.strip().rstrip(';')
    if body.split(None, 1)[0].lower() in ("insert", "update", "delete"):
        wrapped = f"with t as ({body}) select coalesce(json_agg(t), '[]'::json) from t;"
    else:
        wrapped = f"select coalesce(json_agg(t), '[]'::json) from ({body}) t;"
    out = psql(wrapped, role=role, args=("-At",))
    return json.loads(out.strip() or "[]")


def table(rows, cols=None, maxw=48):
    """Plain-text table for terminal answers."""
    if not rows:
        return "(no rows)"
    cols = cols or list(rows[0].keys())
    cell = lambda v: "" if v is None else (str(v) if len(str(v)) <= maxw else str(v)[: maxw - 1] + "…")
    widths = {c: max(len(c), *(len(cell(r.get(c))) for r in rows)) for c in cols}
    line = "  ".join(c.ljust(widths[c]) for c in cols)
    sep = "  ".join("-" * widths[c] for c in cols)
    body = "\n".join("  ".join(cell(r.get(c)).ljust(widths[c]) for c in cols) for r in rows)
    return f"{line}\n{sep}\n{body}"
