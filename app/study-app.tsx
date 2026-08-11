"use client";

import { useCallback, useEffect, useState } from "react";

export type Question = {
  question: string;
  options: string[];
  correctAnswer: string[];
  type: "single" | "multiple";
  correct: boolean;
  index: number;
};

type Mode = "study" | "test";
type TestAnswer = { question: Question; selected: string[]; correct: boolean };

const shuffle = (items: Question[]) => {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
};

const answerIsCorrect = (question: Question, selected: string[]) =>
  selected.length === question.correctAnswer.length && selected.every((answer) => question.correctAnswer.includes(answer));

export default function StudyApp({ questions }: { questions: Question[]; wrongCount?: number }) {
  const [mode, setMode] = useState<Mode>("study");
  const [queue, setQueue] = useState<Question[]>(questions);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [reviewIds, setReviewIds] = useState<number[]>([]);
  const [masteredIds, setMasteredIds] = useState<number[]>([]);
  const [missCounts, setMissCounts] = useState<Record<number, number>>({});
  const [testAnswers, setTestAnswers] = useState<TestAnswer[]>([]);
  const [finished, setFinished] = useState(false);

  const current = queue[cursor];
  const isCorrect = current ? answerIsCorrect(current, selected) : false;
  const isReview = current ? reviewIds.includes(current.index) : false;
  const testSize = Math.min(20, questions.length);

  const startMode = useCallback((nextMode: Mode) => {
    setMode(nextMode);
    setQueue(shuffle(questions).slice(0, nextMode === "test" ? testSize : questions.length));
    setCursor(0);
    setSelected([]);
    setRevealed(false);
    setReviewIds([]);
    setMasteredIds([]);
    setMissCounts({});
    setTestAnswers([]);
    setFinished(false);
  }, [questions, testSize]);

  useEffect(() => {
    setQueue(shuffle(questions));
  }, [questions]);

  const selectOption = useCallback((option: string) => {
    if (!current || revealed || finished) return;
    if (current.type === "single") setSelected([option]);
    else setSelected((prev) => prev.includes(option) ? prev.filter((item) => item !== option) : [...prev, option]);
  }, [current, finished, revealed]);

  const submitStudy = () => {
    if (!current || !selected.length) return;
    setRevealed(true);
    if (answerIsCorrect(current, selected)) {
      setMasteredIds((prev) => prev.includes(current.index) ? prev : [...prev, current.index]);
      setReviewIds((prev) => prev.filter((id) => id !== current.index));
    } else {
      const missNumber = (missCounts[current.index] ?? 0) + 1;
      const [minimumGap, maximumGap] = missNumber === 1 ? [3, 5] : missNumber === 2 ? [7, 10] : [12, 18];
      const gap = minimumGap + Math.floor(Math.random() * (maximumGap - minimumGap + 1));
      setMissCounts((prev) => ({ ...prev, [current.index]: missNumber }));
      setMasteredIds((prev) => prev.filter((id) => id !== current.index));
      setReviewIds((prev) => prev.includes(current.index) ? prev : [...prev, current.index]);
      setQueue((prev) => {
        const next = [...prev];
        const target = cursor + gap + 1;
        if (target > next.length) {
          const needed = target - next.length;
          const fillers = shuffle(questions.filter((question) => question.index !== current.index)).slice(0, needed);
          next.push(...fillers);
        }
        const insertAt = Math.min(target, next.length);
        next.splice(insertAt, 0, current);
        return next;
      });
    }
  };

  const advanceStudy = useCallback(() => {
    if (!revealed) return;
    if (cursor >= queue.length - 1) setFinished(true);
    else setCursor((value) => value + 1);
    setSelected([]);
    setRevealed(false);
  }, [cursor, queue.length, revealed]);

  const submitTest = useCallback(() => {
    if (!current || !selected.length) return;
    const result = { question: current, selected, correct: answerIsCorrect(current, selected) };
    setTestAnswers((prev) => [...prev, result]);
    if (cursor >= queue.length - 1) setFinished(true);
    else setCursor((value) => value + 1);
    setSelected([]);
  }, [current, cursor, queue.length, selected]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!current || finished) return;
      const number = Number(event.key);
      if (number >= 1 && number <= current.options.length) selectOption(current.options[number - 1]);
      if (event.key === "Enter") {
        if (mode === "test") submitTest();
        else if (revealed) advanceStudy();
        else submitStudy();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [advanceStudy, current, finished, mode, revealed, selectOption, submitTest]);

  const testCorrect = testAnswers.filter((answer) => answer.correct).length;

  return (
    <main className="app-shell">
      <header>
        <div className="brand">反假训练</div>
        <nav aria-label="训练模式">
          <button className={mode === "study" ? "active" : ""} onClick={() => startMode("study")}>背题模式</button>
          <button className={mode === "test" ? "active" : ""} onClick={() => startMode("test")}>测试模式</button>
        </nav>
      </header>

      <section className="content" aria-live="polite">
        {finished ? (
          <div className="result-card">
            {mode === "study" ? <>
              <p className="kicker">本轮完成</p>
              <h1>{reviewIds.length ? `还有 ${reviewIds.length} 道题需要巩固` : "这一轮全部掌握"}</h1>
              <p>共掌握 {masteredIds.length} 道题。答错的题已经在本轮后段重新检查，只有复答正确才算掌握。</p>
              <button className="primary" onClick={() => startMode("study")}>再背一轮</button>
            </> : <>
              <p className="kicker">测试结果</p>
              <div className="score">{testCorrect}<span> / {testAnswers.length}</span></div>
              <p>正确率 {testAnswers.length ? Math.round(testCorrect / testAnswers.length * 100) : 0}%</p>
              <div className="mistakes">
                {testAnswers.filter((answer) => !answer.correct).map((answer, index) => <div key={answer.question.index}>
                  <strong>{index + 1}. {answer.question.question}</strong>
                  <span>正确答案：{answer.question.correctAnswer.join("、")}</span>
                </div>)}
                {testCorrect === testAnswers.length && <div>全部答对，没有错题。</div>}
              </div>
              <button className="primary" onClick={() => startMode("test")}>重新测试</button>
            </>}
          </div>
        ) : current ? <>
          <article className="question-card">
            <div className="question-meta">
              <span>{current.type === "multiple" ? "多选题" : "单选题"}</span>
              <b>{mode === "study" ? (isReview ? "复习题 · 再检查一次" : "背题模式") : "测试模式"}</b>
            </div>
            <h1>{current.question}</h1>
            <div className="options">
              {current.options.map((option, index) => {
                const picked = selected.includes(option);
                const answer = current.correctAnswer.includes(option);
                const state = mode === "study" && revealed ? answer ? "correct" : picked ? "wrong" : "" : picked ? "selected" : "";
                return <button key={`${index}-${option}`} className={`option ${state}`} disabled={revealed} onClick={() => selectOption(option)}>
                  <span className="letter">{String.fromCharCode(65 + index)}</span>
                  <span>{option}</span>
                  <span className="mark">{mode === "study" && revealed && answer ? "✓" : mode === "study" && revealed && picked ? "×" : ""}</span>
                </button>;
              })}
            </div>

            {mode === "study" && revealed && <div className={`feedback ${isCorrect ? "right" : "wrong-feedback"}`}>
              <strong>{isCorrect ? (isReview ? "复答正确，这道题已掌握" : "回答正确") : "回答错误，将在随机间隔后再次出现"}</strong>
              <span>正确答案：{current.correctAnswer.join("、")}</span>
            </div>}

            <button className="primary submit" disabled={!selected.length} onClick={mode === "test" ? submitTest : revealed ? advanceStudy : submitStudy}>
              {mode === "test" ? (cursor === queue.length - 1 ? "提交测试" : "下一题") : revealed ? "继续" : "确认答案"}
            </button>
          </article>
        </> : null}
      </section>
    </main>
  );
}
