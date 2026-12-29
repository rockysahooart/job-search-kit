import Link from "next/link";

export default function NotFound() {
  return (
    <main className="login">
      <div className="login-card">
        <h1>Not found</h1>
        <p className="muted">That page or record does not exist.</p>
        <Link href="/">Back to the overview</Link>
      </div>
    </main>
  );
}
