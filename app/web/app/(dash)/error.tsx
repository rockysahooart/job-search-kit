"use client";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="notice notice-bad" role="alert">
      <strong>Something went wrong loading this page.</strong>
      <p>The details are in the server log. No data was changed.</p>
      <button className="btn" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
