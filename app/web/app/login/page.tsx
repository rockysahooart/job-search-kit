import { safeNext } from "@/lib/gate";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  return (
    <main className="gate">
      <form className="gate-card" method="post" action="/api/login">
        <h1>Job search</h1>
        <label htmlFor="pw">Password</label>
        <input
          id="pw"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          aria-invalid={sp.error ? true : undefined}
          aria-describedby={sp.error ? "pw-error" : undefined}
        />
        {sp.error && (
          <p id="pw-error" className="gate-error" role="alert">
            That password didn&apos;t match. Try again.
          </p>
        )}
        <input type="hidden" name="next" value={next} />
        <button type="submit" className="cta-download">
          Enter
        </button>
      </form>
    </main>
  );
}
