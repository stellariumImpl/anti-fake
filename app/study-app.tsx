"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export type Question = {
  question: string;
  options: string[];
  correctAnswer: string[];
  type: "single" | "multiple";
  correct: boolean;
  index: number;
  questionHash?: string;
  favorite?: boolean;
};

type Mode = "study" | "test";
type TestAnswer = { question: Question; selected: string[]; correct: boolean };
type StoredSession = {
  mode: Mode | "favorite";
  favoriteOnly?: boolean;
  queue: number[];
  cursor: number;
  selected: string[];
  revealed: boolean;
  reviewIds: number[];
  masteredIds: number[];
  missCounts: Record<number, number>;
  testAnswers: Array<{ questionIndex: number; selected: string[]; correct: boolean }>;
  finished: boolean;
};

const FAVORITES_KEY = "fanjia-favorite-questions";
const SESSION_KEY = "fanjia-training-session-v1";
const DEVICE_ID_KEY = "fanjia-device-id";
const DEVICE_TOKEN_KEY = "fanjia-device-token";
const DEVICE_INIT_URL = "https://anti-fake-d1g0qfjj5c62c3fbf-1466925244.ap-shanghai.app.tcloudbase.com/device/init";
const MY_QUESTIONS_URL = "https://anti-fake-d1g0qfjj5c62c3fbf-1466925244.ap-shanghai.app.tcloudbase.com/my/questions";
const FAVORITE_SET_URL = "https://anti-fake-d1g0qfjj5c62c3fbf-1466925244.ap-shanghai.app.tcloudbase.com/favorite/set";
const ANSWER_RECORD_URL = "https://anti-fake-d1g0qfjj5c62c3fbf-1466925244.ap-shanghai.app.tcloudbase.com/answer/record";

type QuestionSource = "local" | "cloud";

type CloudQuestion = {
  id?: string;
  questionHash?: string;
  question?: string;
  options?: string[];
  correctAnswer?: string[];
  correctAnswers?: string[];
  type?: "single" | "multiple" | string;
  lastIsCorrect?: boolean;
  favorite?: boolean;
};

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

const stableIndex = (value: string, fallback: number) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(31, hash) + value.charCodeAt(i) | 0;
  return Math.abs(hash) || fallback + 1;
};

const normalizeCloudQuestions = (items: CloudQuestion[]) =>
  items.flatMap((item, index): Question[] => {
    const question = String(item.question || "").trim();
    const options = Array.isArray(item.options) ? item.options.filter(Boolean) : [];
    const correctAnswer = Array.isArray(item.correctAnswer)
      ? item.correctAnswer.filter(Boolean)
      : Array.isArray(item.correctAnswers)
        ? item.correctAnswers.filter(Boolean)
        : [];
    if (!question || options.length < 2 || correctAnswer.length < 1) return [];
    return [{
      question,
      options,
      correctAnswer,
      type: item.type === "multiple" ? "multiple" : "single",
      correct: item.lastIsCorrect === true,
      questionHash: item.questionHash,
      favorite: item.favorite === true,
      index: stableIndex(item.questionHash || item.id || question, index),
    }];
  });

export default function StudyApp({ questions }: { questions: Question[]; wrongCount?: number }) {
  const [activeQuestions, setActiveQuestions] = useState<Question[]>(questions);
  const [questionSource, setQuestionSource] = useState<QuestionSource>("local");
  const [cloudStatus, setCloudStatus] = useState("正在同步云端题库…");
  const [cloudLoading, setCloudLoading] = useState(false);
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
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const current = queue[cursor];
  const isCorrect = current ? answerIsCorrect(current, selected) : false;
  const isReview = current ? reviewIds.includes(current.index) : false;
  const testSize = Math.min(20, activeQuestions.length);
  const cloudFavoriteIds = useMemo(
    () => activeQuestions.filter((question) => question.favorite).map((question) => question.index),
    [activeQuestions]
  );

  const ensureDevice = useCallback(async () => {
    const storedDeviceId = localStorage.getItem(DEVICE_ID_KEY);
    const storedDeviceToken = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (storedDeviceId && storedDeviceToken) {
      return { deviceId: storedDeviceId, deviceToken: storedDeviceToken };
    }
    const response = await fetch(DEVICE_INIT_URL, { method: "POST" });
    if (!response.ok) throw new Error("设备初始化失败");
    const data = await response.json() as { ok?: boolean; deviceId?: string; deviceToken?: string };
    if (!data.ok || !data.deviceId || !data.deviceToken) throw new Error("设备身份创建失败");
    localStorage.setItem(DEVICE_ID_KEY, data.deviceId);
    localStorage.setItem(DEVICE_TOKEN_KEY, data.deviceToken);
    return { deviceId: data.deviceId, deviceToken: data.deviceToken };
  }, []);

  const loadCloudQuestions = useCallback(async () => {
    setCloudLoading(true);
    setCloudStatus("正在同步云端题库…");
    try {
      const device = await ensureDevice();
      const response = await fetch(MY_QUESTIONS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(device),
      });
      const data = await response.json() as { ok?: boolean; error?: string; questions?: CloudQuestion[] };
      if (!response.ok || !data.ok) throw new Error(data.error || "云端题库读取失败");
      const nextQuestions = normalizeCloudQuestions(data.questions || []);
      if (!nextQuestions.length) {
        setQuestionSource("local");
        setActiveQuestions(questions);
        setCloudStatus("云端还没有题，正在使用本地题库");
        return;
      }
      sessionStorage.removeItem(SESSION_KEY);
      setQuestionSource("cloud");
      setActiveQuestions(nextQuestions);
      setCloudStatus(`云端个人题库 · ${nextQuestions.length} 题`);
    } catch {
      setQuestionSource("local");
      setActiveQuestions(questions);
      setCloudStatus("云端暂不可用，正在使用本地题库");
    } finally {
      setCloudLoading(false);
    }
  }, [ensureDevice, questions]);

  const syncFavorite = useCallback(async (question: Question, favorite: boolean) => {
    if (questionSource !== "cloud" || !question.questionHash) return;
    try {
      const device = await ensureDevice();
      await fetch(FAVORITE_SET_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...device,
          questionHash: question.questionHash,
          favorite,
        }),
      });
    } catch {
      setCloudStatus("收藏已在本机更新，云端同步稍后可重试");
    }
  }, [ensureDevice, questionSource]);

  const syncAnswer = useCallback(async (question: Question, userAnswers: string[], correct: boolean, answerMode: Mode) => {
    if (questionSource !== "cloud" || !question.questionHash) return;
    try {
      const device = await ensureDevice();
      await fetch(ANSWER_RECORD_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...device,
          questionHash: question.questionHash,
          userAnswers,
          correct,
          mode: answerMode,
        }),
      });
    } catch {
      setCloudStatus("答题结果已在本机记录，云端同步稍后可重试");
    }
  }, [ensureDevice, questionSource]);

  useEffect(() => {
    let cancelled = false;
    loadCloudQuestions()
      .then(() => {
        if (cancelled) return;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadCloudQuestions]);

  const startMode = useCallback((nextMode: Mode, onlyFavorites = false) => {
    const source = nextMode === "study" && onlyFavorites ? activeQuestions.filter((question) => favoriteIds.includes(question.index)) : activeQuestions;
    setMode(nextMode);
    setFavoriteOnly(nextMode === "study" && onlyFavorites);
    setQueue(shuffle(source).slice(0, nextMode === "test" ? testSize : source.length));
    setCursor(0);
    setSelected([]);
    setRevealed(false);
    setReviewIds([]);
    setMasteredIds([]);
    setMissCounts({});
    setTestAnswers([]);
    setFinished(false);
  }, [activeQuestions, favoriteIds, testSize]);

  useEffect(() => {
    const byIndex = new Map(activeQuestions.map((question) => [question.index, question]));
    try {
      const nextFavoriteIds = questionSource === "cloud"
        ? cloudFavoriteIds
        : (JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]") as number[]).filter((id) => byIndex.has(id));
      setFavoriteIds(nextFavoriteIds);
      const stored = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as StoredSession | null;
      if (stored) {
        const restoredQueue = stored.queue.map((id) => byIndex.get(id)).filter((question): question is Question => Boolean(question));
        if (restoredQueue.length && stored.cursor >= 0 && stored.cursor < restoredQueue.length) {
          setMode(stored.mode === "test" ? "test" : "study");
          setFavoriteOnly(Boolean(stored.favoriteOnly || stored.mode === "favorite"));
          setQueue(restoredQueue);
          setCursor(stored.cursor);
          setSelected(stored.selected);
          setRevealed(stored.revealed);
          setReviewIds(stored.reviewIds.filter((id) => byIndex.has(id)));
          setMasteredIds(stored.masteredIds.filter((id) => byIndex.has(id)));
          setMissCounts(stored.missCounts);
          setTestAnswers(stored.testAnswers.flatMap((answer) => {
            const question = byIndex.get(answer.questionIndex);
            return question ? [{ question, selected: answer.selected, correct: answer.correct }] : [];
          }));
          setFinished(stored.finished);
        } else {
          const source = favoriteOnly ? activeQuestions.filter((question) => nextFavoriteIds.includes(question.index)) : activeQuestions;
          setQueue(shuffle(source));
        }
      } else {
        const source = favoriteOnly ? activeQuestions.filter((question) => nextFavoriteIds.includes(question.index)) : activeQuestions;
        setQueue(shuffle(source));
      }
    } catch {
      const source = favoriteOnly ? activeQuestions.filter((question) => question.favorite) : activeQuestions;
      setQueue(shuffle(source));
    }
    setLoaded(true);
  }, [activeQuestions, cloudFavoriteIds, questionSource]);

  useEffect(() => {
    if (!loaded || questionSource !== "cloud") return;
    setFavoriteIds(cloudFavoriteIds);
  }, [cloudFavoriteIds, loaded, questionSource]);

  useEffect(() => {
    if (!loaded || questionSource !== "cloud" || !favoriteOnly) return;
    setQueue((prev) => {
      const source = activeQuestions.filter((question) => cloudFavoriteIds.includes(question.index));
      if (prev.length === source.length && prev.every((question) => cloudFavoriteIds.includes(question.index))) return prev;
      return shuffle(source);
    });
    setCursor(0);
  }, [activeQuestions, cloudFavoriteIds, favoriteOnly, loaded, questionSource]);

  useEffect(() => {
    if (!loaded || questionSource === "cloud") return;
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds));
  }, [favoriteIds, loaded, questionSource]);

  useEffect(() => {
    if (!loaded || !queue.length) return;
    const stored: StoredSession = {
      mode,
      favoriteOnly,
      queue: queue.map((question) => question.index),
      cursor,
      selected,
      revealed,
      reviewIds,
      masteredIds,
      missCounts,
      testAnswers: testAnswers.map((answer) => ({ questionIndex: answer.question.index, selected: answer.selected, correct: answer.correct })),
      finished,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(stored));
  }, [cursor, favoriteOnly, finished, loaded, masteredIds, missCounts, mode, queue, revealed, reviewIds, selected, testAnswers]);

  const toggleFavorite = () => {
    if (!current) return;
    const adding = !favoriteIds.includes(current.index);
    setFavoriteIds((prev) => adding ? [...prev, current.index] : prev.filter((id) => id !== current.index));
    setActiveQuestions((prev) => prev.map((question) => question.index === current.index ? { ...question, favorite: adding } : question));
    syncFavorite(current, adding);
    if (!adding && favoriteOnly) {
      setQueue((prev) => {
        const next = prev.filter((question) => question.index !== current.index);
        setCursor((value) => Math.min(value, Math.max(next.length - 1, 0)));
        setSelected([]);
        setRevealed(false);
        setFinished(false);
        return next;
      });
      return;
    }
    if (adding && !favoriteOnly) {
      setQueue((prev) => {
        if (prev.slice(cursor + 1).some((question) => question.index === current.index)) return prev;
        const next = [...prev];
        const gap = 4 + Math.floor(Math.random() * 5);
        next.splice(Math.min(cursor + gap + 1, next.length), 0, current);
        return next;
      });
    }
  };

  const selectOption = useCallback((option: string) => {
    if (!current || revealed || finished) return;
    if (current.type === "single") setSelected([option]);
    else setSelected((prev) => prev.includes(option) ? prev.filter((item) => item !== option) : [...prev, option]);
  }, [current, finished, revealed]);

  const submitStudy = () => {
    if (!current || !selected.length) return;
    const correct = answerIsCorrect(current, selected);
    syncAnswer(current, selected, correct, "study");
    setRevealed(true);
    if (correct) {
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
          const fillerSource = favoriteOnly ? activeQuestions.filter((question) => favoriteIds.includes(question.index)) : activeQuestions;
          const fillers = shuffle(fillerSource.filter((question) => question.index !== current.index)).slice(0, needed);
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
    syncAnswer(current, selected, result.correct, "test");
    setTestAnswers((prev) => [...prev, result]);
    if (cursor >= queue.length - 1) setFinished(true);
    else setCursor((value) => value + 1);
    setSelected([]);
  }, [current, cursor, queue.length, selected, syncAnswer]);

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
        <div className="cloud-source" title={cloudStatus}>
          <span className={questionSource === "cloud" ? "online" : ""}>{questionSource === "cloud" ? "云端题库" : "本地题库"}</span>
          <button type="button" onClick={loadCloudQuestions} disabled={cloudLoading}>{cloudLoading ? "同步中" : "刷新"}</button>
        </div>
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
              <button className="primary" onClick={() => startMode("study", favoriteOnly)}>{favoriteOnly ? "再练收藏题" : "再背一轮"}</button>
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
              {mode === "study" && <div className="favorite-switch-row">
                <span>全部题</span>
                <label className="pixel-toggle-label" aria-label="只刷收藏题目">
                  <input type="checkbox" className="pixel-checkbox" checked={favoriteOnly} onChange={(event) => startMode("study", event.target.checked)} />
                  <span className="pixel-toggle-track">
                    <span className="indicator-wrapper indicator-on-wrap">
                      <svg viewBox="0 0 8 8" className="pixel-indicator" fill="currentColor" aria-hidden="true">
                        <path d="M1,4h2v2H1zm1,1h2v2H2zm1,1h2v2H3zm1,-2h2v3H4zm1,-2h2v3H5zm1,-2h2v3H6z" />
                      </svg>
                    </span>
                    <span className="indicator-wrapper indicator-off-wrap">
                      <svg viewBox="0 0 8 8" className="pixel-indicator" fill="currentColor" aria-hidden="true">
                        <path d="M3,3h2v2H3zM2,2h2v2H2zM1,1h2v2H1zM4,2h2v2H4zM5,1h2v2H5zM2,4h2v2H2zM1,5h2v2H1zM4,4h2v2H4zM5,5h2v2H5z" />
                      </svg>
                    </span>
                    <span className="pixel-coin-thumb">
                      <span className="face-svg face-sad">
                        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M3,2h3v1H3zm7,1h3v-1h-3z" />
                          <path d="M4,4h2v3H4zm6,0h2v3h-2z" />
                          <path d="M3,11h2v2H3zm8,0h2v2h-2zm-6,-2h6v2H5z" />
                        </svg>
                      </span>
                      <span className="face-svg face-happy">
                        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M3,2h3v1H3zm7,0h3v1h-3z" />
                          <path d="M4,4h2v3H4zm6,0h2v3h-2z" />
                          <path d="M3,9h2v2H3zm8,0h2v2h-2zm-6,2h6v2H5z" />
                        </svg>
                      </span>
                    </span>
                  </span>
                </label>
                <span>只刷收藏</span>
              </div>}
              <div className="meta-actions">
                <b>{mode === "study" ? favoriteOnly ? "只刷收藏" : isReview ? "复习题 · 再检查一次" : "背题模式" : `第 ${cursor + 1} / ${queue.length} 题`}</b>
                <label className="heart-container" aria-label={favoriteIds.includes(current.index) ? "取消收藏" : "收藏题目"}>
                  <input type="checkbox" className="heart-checkbox" checked={favoriteIds.includes(current.index)} onChange={toggleFavorite} />
                  <span className="heart-svg-container">
                    <svg viewBox="0 0 24 24" className="heart-outline" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Zm-3.585,18.4a2.973,2.973,0,0,1-3.83,0C4.947,16.006,2,11.87,2,8.967a4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,11,8.967a1,1,0,0,0,2,0,4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,22,8.967C22,11.87,19.053,16.006,13.915,20.313Z" />
                    </svg>
                    <svg viewBox="0 0 24 24" className="heart-filled" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Z" />
                    </svg>
                    <svg className="heart-celebrate" width="100" height="100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <polygon points="10,10 20,20" />
                      <polygon points="10,50 20,50" />
                      <polygon points="20,80 30,70" />
                      <polygon points="90,10 80,20" />
                      <polygon points="90,50 80,50" />
                      <polygon points="80,80 70,70" />
                    </svg>
                  </span>
                </label>
              </div>
            </div>
            <h1>{current.question}</h1>
            <div className="options">
              {current.options.map((option, index) => {
                const picked = selected.includes(option);
                const answer = current.correctAnswer.includes(option);
                const state = mode !== "test" && revealed ? answer ? "correct" : picked ? "wrong" : "" : picked ? "selected" : "";
                return <button key={`${index}-${option}`} className={`option ${state}`} disabled={revealed} onClick={() => selectOption(option)}>
                  <span className="letter">{String.fromCharCode(65 + index)}</span>
                  <span>{option}</span>
                  <span className="mark">{mode !== "test" && revealed && answer ? "✓" : mode !== "test" && revealed && picked ? "×" : ""}</span>
                </button>;
              })}
            </div>

            {mode !== "test" && revealed && <div className={`feedback ${isCorrect ? "right" : "wrong-feedback"}`}>
              <strong>{isCorrect ? (isReview ? "复答正确，这道题已掌握" : "回答正确") : "回答错误，将在随机间隔后再次出现"}</strong>
              <span>正确答案：{current.correctAnswer.join("、")}</span>
            </div>}

            <button className="primary submit" disabled={!selected.length} onClick={mode === "test" ? submitTest : revealed ? advanceStudy : submitStudy}>
              {mode === "test" ? (cursor === queue.length - 1 ? "提交测试" : "下一题") : revealed ? "继续" : "确认答案"}
            </button>
          </article>
        </> : mode === "study" && favoriteOnly ? <div className="result-card empty-favorites">
          <p className="kicker">只刷收藏</p>
          <h1>还没有收藏题目</h1>
          <p>在背题或测试时点击星标，收藏的题会安排到后面再出现。</p>
          <button className="primary" onClick={() => startMode("study", false)}>关闭收藏筛选</button>
        </div> : null}
      </section>
    </main>
  );
}
