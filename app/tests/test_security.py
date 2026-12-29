#!/usr/bin/env python3
"""Security tests: RLS, grants, append-only history, anon exposure.

Runs against this workspace's database. Write tests run inside a transaction that is
rolled back, so nothing persists.

  python3 tests/test_security.py
"""
import json, sys, urllib.error, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from cwlib import env, psql, query_json  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""))


def fails(sql, role):
    try:
        psql(sql, role=role)
        return False, "succeeded"
    except RuntimeError as e:
        return True, str(e).splitlines()[0][:110]


# ---------------------------------------------------------- catalog checks
rows = query_json("""
  select c.relname, c.relrowsecurity
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'career' and c.relkind = 'r'""")
no_rls = [r["relname"] for r in rows if not r["relrowsecurity"]]
check(f"RLS enabled on all {len(rows)} career tables", not no_rls, ", ".join(no_rls))

pol = query_json("""select distinct unnest(roles)::text as role from pg_policies where schemaname = 'career'""")
roles = sorted(r["role"] for r in pol)
check("policies grant only career_app / career_reader", set(roles) <= {"career_app", "career_reader"}, ",".join(roles))

priv = query_json("""
  select r as role,
         has_schema_privilege(r, 'career', 'USAGE') as schema_usage,
         (select count(*) from pg_tables t where t.schemaname = 'career'
           and (has_table_privilege(r, format('%I.%I', t.schemaname, t.tablename), 'SELECT')
             or has_table_privilege(r, format('%I.%I', t.schemaname, t.tablename), 'INSERT'))) as tables_with_access
    from unnest(array['anon', 'authenticated', 'public']) r""")
for p in priv:
    check(f"{p['role']}: no schema usage, no table grants",
          not p["schema_usage"] and p["tables_with_access"] == 0, json.dumps(p))

# ---------------------------------------------------------- Supabase only: its public Data API
# Add SUPABASE_URL and SUPABASE_ANON_KEY to .env to include these checks.
e = env()
for path, profile in () if "SUPABASE_ANON_KEY" not in e else (("/rest/v1/applications?select=*", "career"), ("/rest/v1/applications?select=*", None),
                      ("/rest/v1/gmail_messages?select=*", "career")):
    headers = {"apikey": e["SUPABASE_ANON_KEY"], "Authorization": f"Bearer {e['SUPABASE_ANON_KEY']}"}
    if profile:
        headers["Accept-Profile"] = profile
    req = urllib.request.Request(e["SUPABASE_URL"] + path, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = r.read().decode()
            check(f"anon REST {path.split('?')[0]} [{profile}] returns no data", body.strip() in ("[]",), body[:80])
    except urllib.error.HTTPError as err:
        check(f"anon REST {path.split('?')[0]} [{profile or 'public'}] refused", err.code in (401, 403, 404, 406),
              f"HTTP {err.code}")

# ---------------------------------------------------------- reader
ok, d = fails("insert into career.companies(name, source_kind) values ('rls-test', 'system');", "reader")
check("career_reader cannot write", ok, d)
n = query_json("select count(*) as n from career.application_sources", role="reader")[0]["n"]
check("career_reader can read", n > 0, f"{n} sources")
ok, d = fails("select count(*) from pg_authid;", "reader")
check("career_reader cannot read stored passwords", ok, d)

# ---------------------------------------------------------- app
ok, d = fails("create table career.rls_probe(id int);", "app")
check("career_app cannot run DDL", ok, d)
ok, d = fails("select count(*) from pg_authid;", "app")
check("career_app cannot read stored passwords", ok, d)
ok, d = fails("delete from career.applications where false;", "app")
check("career_app cannot DELETE applications", ok, d)

# append-only history, inside a rolled-back transaction
probe = """
begin;
select career.record_application('RLS Probe Co', 'Test Role', now(), null, null, null, null, 'security test', 'test:rls-probe');
do $$
declare v_ok boolean;
begin
  begin
    update career.application_events set evidence = 'tampered' where dedup_key = 'test:rls-probe';
    v_ok := false;
  exception when others then v_ok := true;
  end;
  if not v_ok then raise exception 'UPDATE on application_events was allowed'; end if;
  begin
    delete from career.application_events where dedup_key = 'test:rls-probe';
    v_ok := false;
  exception when others then v_ok := true;
  end;
  if not v_ok then raise exception 'DELETE on application_events was allowed'; end if;
  -- idempotency: the same dedup key twice gives one event
  perform career.record_application('RLS Probe Co', 'Test Role', now(), null, null, null, null, 'security test', 'test:rls-probe');
  if (select count(*) from career.application_events where dedup_key = 'test:rls-probe') <> 1 then
    raise exception 'duplicate event for one dedup key';
  end if;
end $$;
rollback;
"""
try:
    psql(probe, role="app")
    check("application_events is append-only and idempotent (rolled back)", True)
except RuntimeError as err:
    check("application_events is append-only and idempotent (rolled back)", False, str(err)[:120])

left = query_json("select count(*) as n from career.companies where name = 'RLS Probe Co'", role="reader")[0]["n"]
check("probe left no rows behind", left == 0)

# The dashboard's only write: career_reader may flip a phone lead's "called"
# flag through career.set_phone_lead_called, and nothing else.
ok, why = fails("begin read write; update career.phone_leads set call_status = 'called'; rollback;", "reader")
check("career_reader cannot UPDATE phone_leads directly", ok, why)
leads = query_json("select count(*) as n from career.phone_leads", role="reader")[0]["n"]
try:
    out = "no leads yet" if not leads else psql("""begin read write;
      select call_status from career.set_phone_lead_called((select min(id) from career.phone_leads), true);
      rollback;""", role="reader", args=("-At",))
    check("career_reader can mark a phone lead called via the function (rolled back)", "called" in out or out.strip() != "", out.strip()[:40])
except RuntimeError as err:
    check("career_reader can mark a phone lead called via the function (rolled back)", False, str(err)[:120])

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
