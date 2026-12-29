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
            times with: settings.py set gmail_schedule 08:15 17:00
--at-login  starts the database and dashboard when the user logs in.

macOS uses launchd, Windows uses Task Scheduler and its Startup folder, Linux uses
cron. The computer must be awake: macOS and Windows run a missed job when they
can, cron skips it.
"""
import argparse, json, os, platform, plistlib, re, shlex, shutil, subprocess, sys, tempfile
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape
from cwlib import ROOT, psql, settings
from settings import store

AGENTS = Path.home() / "Library" / "LaunchAgents"
PREFIX = "com.jobsearch.workspace"
# One line, because some systems cannot pass a longer text to a program.
PROMPT = "Follow the instructions in docs/scheduled-update.md in this folder."
SYSTEM = platform.system()
STARTUP = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "job-search-workspace.cmd"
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


# ---- Windows
def pythonw():
    """Python without a window. `quiet` then gives the job a hidden one, so nothing pops up."""
    w = Path(sys.executable).with_name("pythonw.exe")
    return str(w if w.exists() else sys.executable)


def task_xml(args, times):
    triggers = "".join(f"<CalendarTrigger><StartBoundary>2026-01-01T{t}:00</StartBoundary><Enabled>true</Enabled>"
                       "<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>" for t in times)
    user = "\\".join(x for x in (os.environ.get("USERDOMAIN"), os.environ.get("USERNAME")) if x)
    return ('<?xml version="1.0" encoding="UTF-16"?><Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">'
            f'<Triggers>{triggers}</Triggers><Principals><Principal id="Author"><UserId>{escape(user)}</UserId>'
            "<LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>"
            "<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"
            "<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable>"
            "<ExecutionTimeLimit>PT2H</ExecutionTimeLimit></Settings>"
            f'<Actions Context="Author"><Exec><Command>{escape(pythonw())}</Command><Arguments>{escape(quiet_args(args))}</Arguments>'
            f"<WorkingDirectory>{escape(str(ROOT))}</WorkingDirectory></Exec></Actions></Task>")


def quiet_args(args):
    return subprocess.list2cmdline([str(ROOT / "scripts" / "schedule.py"), "quiet", *args])


def windows_install(name, args, times):
    if times is None:  # Task Scheduler needs an administrator for "at login"; the Startup folder does not
        STARTUP.parent.mkdir(parents=True, exist_ok=True)
        STARTUP.write_text(f'@echo off\nchcp 65001 >nul\nstart "" "{pythonw()}" {quiet_args(args)}\n'.replace("%", "%%"), encoding="utf-8")
        return ""
    fd, path = tempfile.mkstemp(suffix=".xml")
    os.close(fd)
    try:
        Path(path).write_text(task_xml(args, times), encoding="utf-16")
        r = subprocess.run(["schtasks", "/Create", "/TN", f"{PREFIX}.{name}", "/XML", path, "/F"], capture_output=True, text=True, errors="replace")
        return "" if r.returncode == 0 else (r.stderr or r.stdout).strip()
    finally:
        os.unlink(path)


def quiet(a):
    """What Windows runs: the given script in a hidden window, with its output in data/logs."""
    LOGS.mkdir(parents=True, exist_ok=True)
    python = Path(sys.executable).with_name("python.exe")
    with open(LOGS / f"schedule-{a.args[-1].replace('run-', '')}.log", "a", encoding="utf-8") as log:
        return subprocess.run([str(python if python.exists() else sys.executable), *a.args], cwd=ROOT, stdin=subprocess.DEVNULL,
                              stdout=log, stderr=log, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).returncode


# ---- Linux
def cron_lines(name, args, times):
    cmd = f"cd {shlex.quote(str(ROOT))} && {shlex.quote(sys.executable)} {' '.join(args)} >> data/logs/schedule-{name}.log 2>&1".replace("%", "\\%")
    return [(f"{int(t[3:])} {int(t[:2])} * * * {cmd}" if t else f"@reboot {cmd}") + f"  # {PREFIX}.{name}" for t in times or [None]]


def crontab():
    if not shutil.which("crontab"):
        sys.exit("cron is missing; install it, for example with: sudo apt install cron")
    r = subprocess.run(["crontab", "-l"], capture_output=True, text=True, env=dict(os.environ, LC_ALL="C"))
    if r.returncode and "no crontab" not in r.stderr:  # never save over lines that could not be read
        sys.exit("could not read the current schedule: " + r.stderr.strip())
    return r.stdout.splitlines()


def cron_save(names, new=()):
    """Replace this workspace's lines and keep every other one."""
    keep = [l for l in crontab() if not any(l.endswith(f"# {PREFIX}.{n}") for n in names)]
    r = subprocess.run(["crontab", "-"], input="\n".join([*keep, *new]) + "\n", text=True, capture_output=True)
    if r.returncode:
        sys.exit("could not save the schedule: " + r.stderr.strip())


# ---- every system
def install(a):
    todo = jobs(a)
    if not todo:
        sys.exit("Choose at least one of --feed, --sync, --at-login.")
    if a.sync and not settings().get("agent_command"):
        sys.exit('--sync needs "agent_command" in config/settings.json (see the top of this file).')
    if a.dry_run:
        for name, args, times in todo:
            if SYSTEM == "Darwin":
                print(plist(name, args, times).decode())
                continue
            if SYSTEM == "Windows":
                print(task_xml(args, times) if times else f"{STARTUP}: {pythonw()} {quiet_args(args)}")
                continue
            print("\n".join(cron_lines(name, args, times)))
        return
    LOGS.mkdir(parents=True, exist_ok=True)
    if SYSTEM == "Linux":
        cron_save([n for n, _, _ in todo], [l for job in todo for l in cron_lines(*job)])
        for name, _, times in todo:
            print(f"{name}: installed, " + (", ".join(times) if times else "at login"))
    elif SYSTEM == "Windows":
        for name, args, times in todo:
            problem = windows_install(name, args, times)
            print(f"{name}: " + (f"FAILED {problem}" if problem else "installed, " + (", ".join(times) if times else "at login")))
            if problem:
                sys.exit(1)
    else:
        AGENTS.mkdir(parents=True, exist_ok=True)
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
    if SYSTEM == "Windows":
        on = [n for n in ("feed", "sync") if subprocess.run(["schtasks", "/Query", "/TN", f"{PREFIX}.{n}"], capture_output=True).returncode == 0]
        on += ["login"] if STARTUP.exists() else []
        print("\n".join(f"{n}: scheduled" for n in on) or "nothing scheduled on this computer")
        return
    if SYSTEM == "Linux":
        on = [n for n in ("feed", "sync", "login") if any(l.endswith(f"# {PREFIX}.{n}") for l in crontab())]
        print("\n".join(f"{n}: scheduled" for n in on) or "nothing scheduled on this computer")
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
    if SYSTEM == "Linux":
        cron_save(("feed", "sync", "login"))
    if SYSTEM == "Windows":
        for name in ("feed", "sync"):
            subprocess.run(["schtasks", "/Delete", "/TN", f"{PREFIX}.{name}", "/F"], capture_output=True)
        STARTUP.unlink(missing_ok=True)
    for name in ("feed", "sync", "login") if SYSTEM == "Darwin" else ():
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
    exe = shutil.which(cmd[0])
    if not exe:
        sys.exit(f"cannot find {cmd[0]!r}; use its full path in agent_command")
    return subprocess.run([exe, *(c.replace("{prompt}", PROMPT) for c in cmd[1:])], cwd=ROOT, timeout=3600).returncode


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("install")
    x.add_argument("--feed", nargs="+", type=hhmm); x.add_argument("--sync", nargs="+", type=hhmm)
    x.add_argument("--at-login", action="store_true"); x.add_argument("--dry-run", action="store_true")
    x.set_defaults(f=install)
    for name, f in (("status", status), ("remove", remove), ("run-feed", run_feed), ("run-sync", run_sync)):
        s.add_parser(name).set_defaults(f=f)
    x = s.add_parser("quiet"); x.add_argument("args", nargs="+"); x.set_defaults(f=quiet)  # used by the Windows schedule
    a = p.parse_args()
    sys.exit(a.f(a) or 0)


if __name__ == "__main__":
    main()
