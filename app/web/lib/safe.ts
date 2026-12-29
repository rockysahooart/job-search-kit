import "server-only";

export type Result<T> = { ok: true; data: T } | { ok: false };

// Runs a query and turns failures into a renderable state. The error is
// logged server-side (postgres.js errors carry no credentials).
export async function safe<T>(label: string, p: Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await p };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    console.error(`[db] ${label} failed:`, err.code ?? "", err.message ?? String(e));
    return { ok: false };
  }
}
