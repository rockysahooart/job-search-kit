#!/usr/bin/env python3
"""Start and stop the workspace on this computer.

  python3 scripts/workspace.py start     # database, then the dashboard at http://localhost:4311
  python3 scripts/workspace.py stop
  python3 scripts/workspace.py restart
  python3 scripts/workspace.py status
  python3 scripts/workspace.py backup    # a dated copy of the database in data/backups

Both listen on this computer only. With a cloud database, only the dashboard starts here.
"""
import os, shutil, signal, subprocess, sys, time, urllib.error, urllib.request
from datetime import datetime
from cwlib import ROOT, env, relative

PGDATA = ROOT / "data" / "postgres"
LOGS = ROOT / "data" / "logs"
PID = ROOT / "data" / "run" / "web.pid"
PORT = 4311
URL = f"http://localhost:{PORT}"
WINDOWS = os.name == "nt"
# On Windows a program ends with the terminal that started it, unless it has its own hidden one.
OWN = {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP} if WINDOWS else {}


def is_local():
    return env().get("CAREER_DB_SSL") == "disable"


def pg_ctl(*args, check=True):
    exe = os.path.join(env()["CAREER_PG_BIN"], "pg_ctl")
    # A fixed locale: on macOS PostgreSQL can refuse to start without one.
    return subprocess.run([exe, "-D", str(PGDATA), *args], check=check, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, env=dict(os.environ, LC_ALL="C"), **OWN)


def db_running():
    return is_local() and (PGDATA / "PG_VERSION").exists() and pg_ctl("status", check=False).returncode == 0


def start_db():
    if not is_local() or db_running():
        return
    LOGS.mkdir(parents=True, exist_ok=True)
    try:
        pg_ctl("-w", "-l", str(LOGS / "postgres.log"), "start")
    except subprocess.CalledProcessError:
        tail = (LOGS / "postgres.log").read_text(errors="replace").splitlines()[-5:]
        sys.exit("the database did not start:\n  " + "\n  ".join(tail))


def web_pid():
    try:
        pid = int(PID.read_text())
        # The number may have been reused by another program since, so check the name too.
        if WINDOWS:  # os.kill(pid, 0) would end the program here
            out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"], capture_output=True, text=True, errors="replace").stdout
            return pid if "node.exe" in out.lower() else None
        os.kill(pid, 0)
        cmd = subprocess.run(["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True).stdout
        return pid if "next" in cmd else None
    except (OSError, ValueError):
        return None


def responding():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/health", timeout=5) as r:
            return r.status == 200
    except (urllib.error.URLError, OSError):
        return False


def start_web():
    if web_pid():
        return
    if not (ROOT / "web" / ".next" / "BUILD_ID").exists():
        sys.exit("The dashboard is not built yet: python3 scripts/setup.py web")
    saved = env().get("CAREER_NODE", "")
    node = saved if saved and os.path.exists(saved) else shutil.which("node") or next((p for p in ("/opt/homebrew/bin/node", "/usr/local/bin/node") if os.path.exists(p)), None)
    if not node:
        sys.exit("Node.js is missing")
    LOGS.mkdir(parents=True, exist_ok=True)
    PID.parent.mkdir(parents=True, exist_ok=True)
    log = open(LOGS / "web.log", "a")
    p = subprocess.Popen([node, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", str(PORT)],
                         cwd=ROOT / "web", env=dict(os.environ, NEXT_TELEMETRY_DISABLED="1"), stdout=log, stderr=log,
                         stdin=subprocess.DEVNULL, start_new_session=not WINDOWS, **OWN)
    PID.write_text(str(p.pid))
    for _ in range(40):
        time.sleep(0.5)
        if p.poll() is not None:
            PID.unlink(missing_ok=True)
            sys.exit(f"the dashboard stopped while starting; see data/logs/web.log (is port {PORT} in use?)")
        if responding():
            return
    print("the dashboard is slow to answer; see data/logs/web.log")


def stop_web():
    pid = web_pid()
    if pid:
        os.kill(pid, signal.SIGTERM)
        for _ in range(20):
            if not web_pid():
                break
            time.sleep(0.25)
    PID.unlink(missing_ok=True)


def status():
    print(f"database   {'running' if db_running() else ('cloud' if not is_local() else 'stopped')}")
    print(f"dashboard  {'running at ' + URL if web_pid() and responding() else 'stopped'}")


def backup():
    if not is_local():
        sys.exit("A cloud database is backed up from its own dashboard.")
    e, out = env(), ROOT / "data" / "backups" / f"workspace-{datetime.now():%Y-%m-%d-%H%M}.dump"
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([os.path.join(e["CAREER_PG_BIN"], "pg_dump"), "-Fc", "-n", "career", "-f", str(out),
                    f"host=127.0.0.1 port={e['CAREER_DB_PORT']} dbname=postgres user=postgres sslmode=disable"],
                   check=True, env=dict(os.environ, PGPASSWORD=e["CAREER_SUPERUSER_PASSWORD"]))
    out.chmod(0o600)
    print(f"saved {relative(out)}")


def main():
    cmd = sys.argv[1] if len(sys.argv) == 2 else ""
    if cmd in ("stop", "restart"):
        stop_web()
        if cmd == "stop" and db_running():
            pg_ctl("-m", "fast", "stop")
    if cmd in ("start", "restart"):
        start_db()
        start_web()
    if cmd == "backup":
        return backup()
    if cmd not in ("start", "stop", "restart", "status"):
        sys.exit(__doc__)
    status()


if __name__ == "__main__":
    main()
