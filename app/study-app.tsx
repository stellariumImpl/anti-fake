"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export type Question = {
  question: string;
  options: string[];
  correctAnswer: string[];
  type: "single" | "multiple";
  correct: boolean;
  index: number;
};

type Mode = "all" | "wrong";

const shuffle = (items: Question[]) => {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
};

export default function StudyApp({ questions, wrongCount }: { questions: Question[]; wrongCount: number }) {
  const [mode, setMode] = useState<Mode>("all");
  const pool = useMemo(() => mode === "wrong" ? questions.filter((q) => !q.correct) : questions, [mode, questions]);
  const [queue, setQueue] = useState<Question[]>(questions);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [correctTotal, setCorrectTotal] = useState(0);
  const [answeredTotal, setAnsweredTotal] = useState(0);
  const [starred, setStarred] = useState<number[]>([]);

  const current = queue[cursor];
  const isCorrect = current ? selected.length === current.correctAnswer.length && selected.every((answer) => current.correctAnswer.includes(answer)) : false;

  const resetRound = useCallback((nextMode: Mode = mode) => {
    const nextPool = nextMode === "wrong" ? questions.filter((q) => !q.correct) : questions;
    setQueue(shuffle(nextPool));
    setCursor(0);
    setSelected([]);
    setRevealed(false);
  }, [mode, questions]);

  const chooseMode = (nextMode: Mode) => {
    setMode(nextMode);
    resetRound(nextMode);
  };

  const selectOption = (option: string) => {
    if (revealed) return;
    if (current.type === "single") setSelected([option]);
    else setSelected((prev) => prev.includes(option) ? prev.filter((item) => item !== option) : [...prev, option]);
  };

  const reveal = useCallback(() => {
    if (!current || !selected.length || revealed) return;
    const right = selected.length === current.correctAnswer.length && selected.every((answer) => current.correctAnswer.includes(answer));
    setRevealed(true);
    setAnsweredTotal((value) => value + 1);
    if (right) setCorrectTotal((value) => value + 1);
  }, [current, revealed, selected]);

  const nextQuestion = useCallback(() => {
    if (!revealed) return;
    if (cursor >= queue.length - 1) {
      setQueue(shuffle(pool));
      setCursor(0);
    } else {
      setCursor((value) => value + 1);
    }
    setSelected([]);
    setRevealed(false);
  }, [cursor, pool, queue.length, revealed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!current) return;
      const number = Number(event.key);
      if (!revealed && number >= 1 && number <= current.options.length) selectOption(current.options[number - 1]);
      if (event.key === "Enter") revealed ? nextQuestion() : reveal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, nextQuestion, reveal, revealed]);

  const toggleStar = () => current && setStarred((prev) => prev.includes(current.index) ? prev.filter((id) => id !== current.index) : [...prev, current.index]);

  useEffect(() => {
    setQueue(shuffle(questions));
  }, [questions]);

  if (!current) return null;

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="拾题首页"><span className="brand-mark">拾</span><span>拾题</span></a>
        <div className="header-stats" aria-label="本次练习统计">
          <span>已答 <strong>{answeredTotal}</strong></span>
          <span className="divider" />
          <span>正确率 <strong>{answeredTotal ? Math.round(correctTotal / answeredTotal * 100) : 0}%</strong></span>
        </div>
      </header>

      <section className="shell" id="top">
        <aside className="sidebar">
          <div>
            <p className="eyebrow">学习模式</p>
            <h1>把题目<br />真正记住。</h1>
            <p className="intro">不赶时间，不拼手速。每次专注一道，带着答案走向下一题。</p>
          </div>
          <nav className="mode-switch" aria-label="题库范围">
            <button className={mode === "all" ? "active" : ""} onClick={() => chooseMode("all")}><span>全部题库</span><b>{questions.length}</b></button>
            <button className={mode === "wrong" ? "active" : ""} onClick={() => chooseMode("wrong")}><span>只练错题</span><b>{wrongCount}</b></button>
          </nav>
          <div className="side-note"><span className="spark">✶</span><p><strong>键盘也能用</strong><br />数字键选项 · Enter 确认</p></div>
        </aside>

        <section className="study-column" aria-live="polite">
          <div className="progress-row">
            <div><span className="status-dot" />随机抽题中</div>
            <span>{String(cursor + 1).padStart(2, "0")} / {String(queue.length).padStart(2, "0")}</span>
          </div>
          <div className="progress-track"><span style={{ width: `${((cursor + 1) / queue.length) * 100}%` }} /></div>

          <article className="question-card">
            <div className="card-meta">
              <span className="type-tag">{current.type === "multiple" ? "多选题" : "单选题"}</span>
              <button className={`star ${starred.includes(current.index) ? "starred" : ""}`} onClick={toggleStar} aria-label="收藏这道题">{starred.includes(current.index) ? "★" : "☆"}</button>
            </div>
            <h2>{current.question}</h2>
            <div className="options">
              {current.options.map((option, index) => {
                const picked = selected.includes(option);
                const answer = current.correctAnswer.includes(option);
                const state = revealed ? answer ? "correct" : picked ? "wrong" : "" : picked ? "selected" : "";
                return <button key={option} className={`option ${state}`} onClick={() => selectOption(option)} disabled={revealed}>
                  <span className="option-key">{String.fromCharCode(65 + index)}</span>
                  <span>{option}</span>
                  <span className="option-mark">{revealed && answer ? "✓" : revealed && picked ? "×" : ""}</span>
                </button>;
              })}
            </div>

            {revealed && <div className={`answer-note ${isCorrect ? "right" : "miss"}`}>
              <span>{isCorrect ? "✶" : "→"}</span>
              <p><strong>{isCorrect ? "记得很准" : "这道再记一次"}</strong><br />正确答案：{current.correctAnswer.join("、")}</p>
            </div>}

            <div className="actions">
              <p>{revealed ? "答案已揭晓" : selected.length ? "已选择，确认后查看答案" : "先选一个你认为正确的答案"}</p>
              <button className="primary" disabled={!selected.length} onClick={revealed ? nextQuestion : reveal}>
                {revealed ? "下一题" : "确认答案"}<span>→</span>
              </button>
            </div>
          </article>
        </section>
      </section>
    </main>
  );
}
