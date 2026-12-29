// The study guide for one interview, from career.interviews.study. The agent writes it
// with the user (docs/interviews.md); anything malformed is dropped, never shown broken.
export type Flashcard = { part?: string; front: string; back: string };
export type Term = { term: string; meaning: string; note?: string };
export type Choice = { prompt: string; answer: string; wrong: string[]; why?: string };
export type Step = { term: string; does: string; note?: string };
export type Study = { questions: Flashcard[]; terms: Term[]; choices: Choice[]; flow: Step[]; ask: string[]; close: string | null };

type Obj = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const rows = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Obj => typeof x === "object" && x !== null) : []);

export function parseStudy(raw: unknown): Study {
  const s = (typeof raw === "object" && raw !== null ? raw : {}) as Obj;
  return {
    questions: rows(s.questions).flatMap((q) => (text(q.front) && text(q.back) ? [{ part: text(q.part), front: text(q.front)!, back: text(q.back)! }] : [])),
    terms: rows(s.terms).flatMap((t) => (text(t.term) && text(t.meaning) ? [{ term: text(t.term)!, meaning: text(t.meaning)!, note: text(t.note) }] : [])),
    choices: rows(s.choices).flatMap((c) => {
      const wrong = Array.isArray(c.wrong) ? c.wrong.filter((w): w is string => Boolean(text(w))) : [];
      return text(c.prompt) && text(c.answer) && wrong.length > 0 ? [{ prompt: text(c.prompt)!, answer: text(c.answer)!, wrong, why: text(c.why) }] : [];
    }),
    flow: rows(s.flow).flatMap((f) => (text(f.term) && text(f.does) ? [{ term: text(f.term)!, does: text(f.does)!, note: text(f.note) }] : [])),
    ask: Array.isArray(s.ask) ? s.ask.filter((a): a is string => Boolean(text(a))) : [],
    close: text(s.close) ?? null,
  };
}
