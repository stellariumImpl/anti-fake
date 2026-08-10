import type { Metadata } from "next";
import records from "../data/answer_record.json";
import StudyApp, { type Question } from "./study-app";

export const metadata: Metadata = {
  title: "拾题 · 反假知识背题",
  description: "从历史作答记录中随机抽题，随时回顾错题。",
};

export default function Home() {
  const questions = [...records.wrong, ...records.correct] as Question[];
  return <StudyApp questions={questions} wrongCount={records.wrong.length} />;
}
