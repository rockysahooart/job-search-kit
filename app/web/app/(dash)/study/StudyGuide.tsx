"use client";

import { useEffect, useMemo, useState } from "react";
import type { Choice, Flashcard, Study, Term } from "@/lib/study";

// Learning modes for the interview study guide: flashcards and multiple choice.
// Progress stays in this browser only (localStorage); nothing is written to the DB.

type Saved = { known: string[]; best: number | null };

function load(key: string): Saved {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Saved>;
      return { known: Array.isArray(s.known) ? s.known : [], best: typeof s.best === "number" ? s.best : null };
    }
  } catch {}
  return { known: [], best: null };
}
function save(key: string, s: Saved) {
  try {
    localStorage.setItem(key, JSON.stringify(s));
  } catch {}
}

// Seeded shuffle, so the server and the browser render the same first quiz.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(list: T[], r: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type Card = { id: string; label: string; front: string; back: string; note?: string };
type DeckName = "questions" | "terms";
type Decks = Record<DeckName, { name: string; cards: Card[] }>;
function decksOf(questions: Flashcard[], terms: Term[]): Decks {
  return {
    questions: {
      name: "Interview questions",
      cards: questions.map((q, i) => ({ id: `q${i}`, label: [`Question ${i + 1}`, q.part].filter(Boolean).join(" · "), front: q.front, back: q.back })),
    },
    terms: { name: "Terms", cards: terms.map((t, i) => ({ id: `t${i}`, label: "Term", front: t.term, back: t.meaning, note: t.note })) },
  };
}

type Q = { id: string; prompt: string; options: string[]; answer: string; why: string };
type Topic = "mixed" | "terms" | "story";

function buildQuiz(seed: number, topic: Topic, terms: Term[], choices: Choice[]): Q[] {
  const r = rng(seed);
  // A term question needs three other terms to choose from.
  const termQs: Q[] = (terms.length < 4 ? [] : shuffle(terms, r)).map((t, i) => {
    const others = shuffle(terms.filter((x) => x.term !== t.term), r).slice(0, 3);
    const byMeaning = i % 2 === 0;
    const answer = byMeaning ? t.meaning : t.term;
    return {
      id: `${byMeaning ? "t" : "r"}-${t.term}`,
      prompt: byMeaning ? `What does “${t.term}” mean?` : `Which term means: ${t.meaning}`,
      answer,
      options: shuffle([answer, ...others.map((o) => (byMeaning ? o.meaning : o.term))], r),
      why: t.note ?? "",
    };
  });
  const storyQs: Q[] = shuffle(choices, r).map((c) => ({
    id: c.prompt,
    prompt: c.prompt,
    answer: c.answer,
    options: shuffle([c.answer, ...c.wrong], r),
    why: c.why ?? "",
  }));
  if (topic === "terms") return termQs.slice(0, 10);
  if (topic === "story") return storyQs.slice(0, 10);
  return shuffle([...termQs.slice(0, 5), ...storyQs.slice(0, 5)], r);
}

export function StudyGuide({ interviewId, study }: { interviewId: string; study: Study }) {
  const key = `study:${interviewId}:v1`;
  const decks = useMemo(() => decksOf(study.questions, study.terms), [study]);
  const hasQuiz = study.terms.length >= 4 || study.choices.length > 0;
  const [mode, setMode] = useState<"cards" | "quiz">("cards");
  const [saved, setSaved] = useState<Saved>({ known: [], best: null });
  useEffect(() => setSaved(load(key)), [key]);
  const update = (s: Saved) => {
    setSaved(s);
    save(key, s);
  };

  return (
    <div className="study">
      <div className="pill-row" aria-label="Study mode">
        <button type="button" className="pill" aria-pressed={mode === "cards"} onClick={() => setMode("cards")}>
          Flashcards
        </button>
        {hasQuiz ? (
          <button type="button" className="pill" aria-pressed={mode === "quiz"} onClick={() => setMode("quiz")}>
            Multiple choice
          </button>
        ) : null}
      </div>
      {mode === "cards" ? <Flashcards decks={decks} saved={saved} update={update} /> : <Quiz study={study} saved={saved} update={update} />}
    </div>
  );
}

function Flashcards({ decks, saved, update }: { decks: Decks; saved: Saved; update: (s: Saved) => void }) {
  const names = (Object.keys(decks) as DeckName[]).filter((d) => decks[d].cards.length > 0);
  const [deck, setDeck] = useState<DeckName>(names[0]);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const cards = decks[deck].cards;
  const known = new Set(saved.known);
  const knownCount = cards.filter((c) => known.has(c.id)).length;
  const card = cards[index % cards.length];

  function pick(d: DeckName) {
    setDeck(d);
    setIndex(0);
    setShown(false);
  }
  // Move to the next card still to learn; if all are known, just the next one.
  function advance() {
    setShown(false);
    for (let step = 1; step <= cards.length; step++) {
      const n = (index + step) % cards.length;
      if (!known.has(cards[n].id) || step === cards.length) {
        setIndex(n);
        return;
      }
    }
  }
  function mark(gotIt: boolean) {
    const next = new Set(saved.known);
    if (gotIt) next.add(card.id);
    else next.delete(card.id);
    update({ ...saved, known: [...next] });
    if (gotIt) known.add(card.id);
    else known.delete(card.id);
    advance();
  }
  function resetDeck() {
    update({ ...saved, known: saved.known.filter((id) => !cards.some((c) => c.id === id)) });
    setIndex(0);
    setShown(false);
  }

  return (
    <div className="study-pane">
      <div className="pill-row" aria-label="Deck">
        {names.map((d) => (
          <button key={d} type="button" className="pill" aria-pressed={deck === d} onClick={() => pick(d)}>
            {decks[d].name} <span className="pill-count">{decks[d].cards.length}</span>
          </button>
        ))}
      </div>

      <div className="study-progress">
        <span>
          {knownCount} of {cards.length} known
        </span>
        <span className="bar" aria-hidden="true">
          <span className="bar-fill" style={{ width: `${(knownCount / cards.length) * 100}%` }} />
        </span>
      </div>

      <article className="card study-card" aria-live="polite">
        <p className="study-label">
          {card.label} · card {(index % cards.length) + 1} of {cards.length}
          {known.has(card.id) ? " · known" : ""}
        </p>
        <h2 className="study-front">{card.front}</h2>
        {shown ? (
          <div className="study-back">
            <p>{card.back}</p>
            {card.note ? <p className="study-note">{card.note}</p> : null}
          </div>
        ) : (
          <p className="study-hint">Say your answer out loud first, then check it.</p>
        )}
      </article>

      <div className="study-actions">
        {shown ? (
          <>
            <button type="button" className="btn btn-tint" onClick={() => mark(false)}>
              Practice again
            </button>
            <button type="button" className="btn" onClick={() => mark(true)}>
              Got it
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-tint" onClick={advance}>
              Skip
            </button>
            <button type="button" className="btn" onClick={() => setShown(true)}>
              Show answer
            </button>
          </>
        )}
      </div>
      {knownCount > 0 ? (
        <button type="button" className="study-reset" onClick={resetDeck}>
          Start this deck over
        </button>
      ) : null}
    </div>
  );
}

function Quiz({ study, saved, update }: { study: Study; saved: Saved; update: (s: Saved) => void }) {
  const topics: [Topic, string][] =
    study.terms.length >= 4 && study.choices.length > 0
      ? [["mixed", "Mixed"], ["terms", "Terms"], ["story", "Your story and answers"]]
      : study.choices.length > 0
        ? [["story", "Your story and answers"]]
        : [["terms", "Terms"]];
  const [topic, setTopic] = useState<Topic>(topics[0][0]);
  const [seed, setSeed] = useState(1);
  const quiz = useMemo(() => buildQuiz(seed, topic, study.terms, study.choices), [seed, topic, study]);
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [missed, setMissed] = useState<Q[]>([]);
  const done = at >= quiz.length;
  const q = quiz[Math.min(at, quiz.length - 1)];

  function restart(nextTopic: Topic = topic) {
    setTopic(nextTopic);
    setSeed((s) => s + 1);
    setAt(0);
    setPicked(null);
    setScore(0);
    setMissed([]);
  }
  function choose(option: string) {
    if (picked) return;
    setPicked(option);
    if (option === q.answer) setScore((s) => s + 1);
    else setMissed((m) => [...m, q]);
  }
  function next() {
    const finished = at + 1 >= quiz.length;
    if (finished) {
      const pct = Math.round((score / quiz.length) * 100);
      if (saved.best === null || pct > saved.best) update({ ...saved, best: pct });
    }
    setAt((a) => a + 1);
    setPicked(null);
  }

  return (
    <div className="study-pane">
      <div className="pill-row" aria-label="Quiz topic">
        {topics.map(([t, label]) => (
          <button key={t} type="button" className="pill" aria-pressed={topic === t} onClick={() => restart(t)}>
            {label}
          </button>
        ))}
      </div>

      <div className="study-progress">
        <span>
          {done ? quiz.length : at + 1} of {quiz.length} · {score} right
          {saved.best !== null ? ` · best ${saved.best}%` : ""}
        </span>
        <span className="bar" aria-hidden="true">
          <span className="bar-fill" style={{ width: `${((done ? quiz.length : at) / quiz.length) * 100}%` }} />
        </span>
      </div>

      {done ? (
        <article className="card study-card">
          <p className="study-label">Round finished</p>
          <h2 className="study-front">
            {score} of {quiz.length} right
          </h2>
          {missed.length ? (
            <div className="study-back">
              <p>Review these:</p>
              <ul className="study-missed">
                {missed.map((m) => (
                  <li key={m.id}>
                    <strong>{m.prompt}</strong>
                    <span>{m.answer}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="study-hint">Every answer right. Try another round to see new questions.</p>
          )}
        </article>
      ) : (
        <article className="card study-card">
          <p className="study-label">Question {at + 1}</p>
          <h2 className="study-front">{q.prompt}</h2>
          <ul className="study-options">
            {q.options.map((o) => {
              const state = !picked ? "" : o === q.answer ? "is-right" : o === picked ? "is-wrong" : "is-dim";
              return (
                <li key={o}>
                  <button type="button" className={`study-option ${state}`} onClick={() => choose(o)} disabled={!!picked} aria-pressed={picked === o}>
                    {o}
                  </button>
                </li>
              );
            })}
          </ul>
          {picked ? (
            <p className="study-note" role="status">
              {picked === q.answer ? "Right. " : `The answer: ${q.answer}. `}
              {q.why}
            </p>
          ) : null}
        </article>
      )}

      <div className="study-actions">
        {done ? (
          <button type="button" className="btn" onClick={() => restart()}>
            New round
          </button>
        ) : picked ? (
          <button type="button" className="btn" onClick={next}>
            {at + 1 >= quiz.length ? "See results" : "Next question"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
