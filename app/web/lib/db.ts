import "server-only";
import postgres from "postgres";

// The dashboard connects as career_reader, which can only SELECT. On this
// computer that is a private PostgreSQL on 127.0.0.1; in the cloud it is
// Supabase's transaction pooler. This server-only module is the only path to the data.
//   leadWriter is the same role on one connection. The two checkboxes use it to call
//   a function that flips one flag, inside an explicit read-write transaction.

type Sql = ReturnType<typeof postgres>;

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing server environment variable ${name}`);
  return v;
}

// max_pipeline is a supported runtime option that the published types omit.
type Options = postgres.Options<Record<string, postgres.PostgresType>> & { max_pipeline: number };

function connect(role: "career_reader", passwordVar: string, single = false): Sql {
  const options: Options = {
    host: required("CAREER_DB_HOST"),
    port: Number(required("CAREER_DB_PORT")),
    database: process.env.CAREER_DB_NAME || "postgres",
    username: `${role}${process.env.CAREER_DB_USER_SUFFIX ?? ""}`,
    password: required(passwordVar),
    ssl: process.env.CAREER_DB_SSL === "disable" ? false : "require",
    prepare: false, // transaction pooler does not support prepared statements
    // No pipelining: through the Supavisor transaction pooler, queries
    // pipelined on one connection lose their responses and hang. With 0,
    // extra queries wait for a free connection instead.
    max_pipeline: 0,
    max: 3,
    // sql.begin needs postgres.js to reserve the connection, which it never does
    // with max_pipeline 0: BEGIN then fails as UNSAFE_TRANSACTION and leaves the
    // pooled connection inside an open transaction. The single-connection writer
    // keeps the default pipelining; it only ever runs one query at a time.
    ...(single ? { max: 1, max_pipeline: 100 } : {}),
    idle_timeout: 20,
    connect_timeout: 10,
    connection: { application_name: "job-search-dashboard" },
  };
  return postgres(options);
}

// Created lazily so the build never needs credentials, and reused across
// requests (and hot reloads in dev).
const g = globalThis as unknown as { __careerReader?: Sql; __leadWriter?: Sql };

export function reader(): Sql {
  if (!g.__careerReader) g.__careerReader = connect("career_reader", "CAREER_READER_PASSWORD");
  return g.__careerReader;
}

export function leadWriter(): Sql {
  if (!g.__leadWriter) g.__leadWriter = connect("career_reader", "CAREER_READER_PASSWORD", true);
  return g.__leadWriter;
}
