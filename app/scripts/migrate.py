#!/usr/bin/env python3
"""Apply supabase/migrations/*.sql in order, as career_owner, once each.

Tracks applied files in career.schema_migrations (version + sha256). A file
that changed after it was applied is an error: write a new migration instead.

  python3 scripts/migrate.py           # apply pending
  python3 scripts/migrate.py --status  # list applied/pending
"""
import hashlib, sys
from cwlib import ROOT, psql, query_json

MIG = ROOT / "supabase" / "migrations"

BOOT = """
create table if not exists career.schema_migrations (
  version text primary key, sha256 text not null, applied_at timestamptz not null default now());
alter table career.schema_migrations enable row level security;
revoke all on career.schema_migrations from public, anon, authenticated;
grant select on career.schema_migrations to career_reader, career_app;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='career' and tablename='schema_migrations' and policyname='read') then
    create policy read on career.schema_migrations for select to career_reader, career_app using (true);
  end if;
end $$;
"""


def main():
    psql(BOOT, role="owner")
    applied = {r["version"]: r["sha256"] for r in query_json("select version, sha256 from career.schema_migrations", role="owner")}
    files = sorted(MIG.glob("*.sql"))
    pending = []
    for f in files:
        sha = hashlib.sha256(f.read_bytes()).hexdigest()
        v = f.stem
        if v in applied:
            if applied[v] != sha:
                sys.exit(f"ERROR {f.name} changed after it was applied. Add a new migration instead.")
            if "--status" in sys.argv:
                print(f"applied  {f.name}")
        else:
            pending.append((f, v, sha))
            if "--status" in sys.argv:
                print(f"pending  {f.name}")
    if "--status" in sys.argv:
        return
    for f, v, sha in pending:
        # one transaction per file, recorded in the same transaction
        body = f.read_text(encoding="utf-8")
        sql = f"begin;\n{body}\ninsert into career.schema_migrations(version, sha256) values ('{v}', '{sha}');\ncommit;\n"
        psql(sql, role="owner")
        print(f"applied  {f.name}")
    if not pending:
        print("up to date")


if __name__ == "__main__":
    main()
