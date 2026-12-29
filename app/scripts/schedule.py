#!/usr/bin/env python3
"""Scheduled updates on this computer.

  python3 scripts/schedule.py install [--feed 08:00 13:00] [--sync 08:15 17:00] [--at-login]
  python3 scripts/schedule.py install --dry-run ...   # show what would be installed
  python3 scripts/schedule.py status
  python3 scripts/schedule.py remove
  python3 scripts/schedule.py run-feed | run-sync     # what the schedule calls; also fine by hand

--feed      refreshes the job feed. Needs no agent.
--sync      reads new Gmail messages and prepares for new interviews. This needs
            an agent, because only the agent can reach Gmail. It runs the command in
            config/settings.json "agent_command", a list such as
            ["my-agent", "run", "{prompt}"]; {prompt} becomes the update prompt.
            If the agent has its own scheduler, use that instead and record the
            times with: settings.py set gmail_schedule '["08:15", "17:00"]'
--at-login  starts the database and dashboard when the user logs in.

macOS uses launchd. On Linux, install prints lines for `crontab -e`. The
computer must be awake: launchd runs a missed job at the next wake, cron skips it.
"""
import argparse, json, os, platform, plistlib, re, shlex, subprocess, sys
from datetime import datetime
from pathlib import Path
from cwlib import ROOT, psql, settings
from settings import store

AGENTS = Path.home() / "Library" / "LaunchAgents"
PREFIX = "com.jobsearch.workspace"
PROMPT = ROOT / "docs" / "scheduled-update.md"
LOGS = ROOT / "data" / "logs"
PATHS = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"


def hhmm(t):
    if not re.fullmatch(r"([01]?\d|2[0-3]):[0-5]\d", t):
        raise argparse.ArgumentTypeError(f"{t!r} is not a time such as 08:00")
    h, m = t.split(":")
    return f"{int(h):02d}:{m}"


def jobs(a):
    """(name, arguments, times or None for at-login)"""
    out = []
    if a.feed:
        out.append(("feed", ["scripts/schedule.py", "run-feed"], a.feed))
    if a.sync:
        out.append(("sync", ["scripts/schedule.py", "run-sync"], a.sync))
    if a.at_login:
        out.append(("login", ["scripts/workspace.py", "start"], None))
    return out


def plist(name, args, times):
    d = {"Label": f"{PREFIX}.{name}", "ProgramArguments": [sys.executable, *args], "WorkingDirectory": str(ROOT),
         "EnvironmentVariables": {"PATH": f"{os.path.dirname(sys.executable)}:{os.path.expanduser('~/.local/bin')}:{PATHS}"},
         "StandardOutPath": str(LOGS / f"schedule-{name}.log"), "StandardErrorPath": str(LOGS / f"schedule-{name}.log"),
         "AbandonProcessGroup": True}  # keep the database and dashboard running after the job ends
    if times is None:
        d["RunAtLoad"] = True
    else:
        d["StartCalendarInterval"] = [{"Hour": int(t[:2]), "Minute": int(t[3:])} for t in times]
    return plistlib.dumps(d)


def install(a):
    todo = jobs(a)
    if not todo:
        sys.exit("Choose at least one of --feed, --sync, --at-login.")
    if a.sync and not settings().get("agent_command"):
        sys.exit('--sync needs "agent_command" in config/settings.json (see the top of this file).')
    mac = platform.system() == "Darwin"
    if a.dry_run or not mac:
        for name, args, times in todo:
            if mac:
                print(plist(name, args, times).decode())
                continue
            cmd = f"cd {shlex.quote(str(ROOT))} && {shlex.quote(sys.executable)} {' '.join(args)} >> data/logs/schedule-{name}.log 2>&1"
            for t in times or [None]:
                print(f"{int(t[3:])} {int(t[:2])} * * * {cmd}" if t else f"@reboot {cmd}")
        if not a.dry_run:
            print("\nAdd the lines above with `crontab -e`.", file=sys.stderr)
        if a.dry_run:
            return
    else:
        AGENTS.mkdir(parents=True, exist_ok=True)
        LOGS.mkdir(parents=True, exist_ok=True)
        for name, args, times in todo:
            f = AGENTS / f"{PREFIX}.{name}.plist"
            subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{PREFIX}.{name}"], capture_output=True)
            f.write_bytes(plist(name, args, times))
            r = subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(f)], capture_output=True, text=True)
            print(f"{name}: " + ("installed, " + (", ".join(times) if times else "at login") if r.returncode == 0 else "FAILED " + r.stderr.strip()))
            if r.returncode:
                sys.exit(1)
    # The dashboard shows these times, so record only what was installed.
    if a.feed:
        psql(store("feed_schedule", a.feed), role="app")
    if a.sync:
        psql(store("gmail_schedule", a.sync), role="app")


def status(_):
    if platform.system() != "Darwin":
        print("On Linux, see `crontab -l`.")
        return
    any_ = False
    for name in ("feed", "sync", "login"):
        r = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{PREFIX}.{name}"], capture_output=True, text=True)
        if r.returncode == 0:
            any_ = True
            code = re.search(r"last exit code = (.+)", r.stdout)
            print(f"{name}: scheduled; last exit code {code.group(1) if code else 'unknown'}")
    if not any_:
        print("nothing scheduled on this computer")


def remove(_):
    if platform.system() != "Darwin":
        sys.exit("On Linux, delete the lines with `crontab -e`.")
    for name in ("feed", "sync", "login"):
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{PREFIX}.{name}"], capture_output=True)
        (AGENTS / f"{PREFIX}.{name}.plist").unlink(missing_ok=True)
    psql(store("feed_schedule", []) + store("gmail_schedule", []), role="app")
    print("schedule removed")


def run_feed(_):
    import workspace
    print(f"--- {datetime.now():%Y-%m-%d %H:%M}", flush=True)
    workspace.start_db()
    return subprocess.run([sys.executable, "scripts/job_discovery.py", "run", "--trigger", "schedule"], cwd=ROOT).returncode


def run_sync(_):
    import workspace
    print(f"--- {datetime.now():%Y-%m-%d %H:%M}", flush=True)
    workspace.start_db()
    cmd = settings().get("agent_command")
    if not isinstance(cmd, list) or not any("{prompt}" in c for c in cmd):
        sys.exit('"agent_command" must be a list that contains "{prompt}"')
    prompt = PROMPT.read_text()
    return subprocess.run([c.replace("{prompt}", prompt) for c in cmd], cwd=ROOT, timeout=3600).returncode


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("install")
    x.add_argument("--feed", nargs="+", type=hhmm); x.add_argument("--sync", nargs="+", type=hhmm)
    x.add_argument("--at-login", action="store_true"); x.add_argument("--dry-run", action="store_true")
    x.set_defaults(f=install)
    for name, f in (("status", status), ("remove", remove), ("run-feed", run_feed), ("run-sync", run_sync)):
        s.add_parser(name).set_defaults(f=f)
    a = p.parse_args()
    sys.exit(a.f(a) or 0)


if __name__ == "__main__":
    main()
