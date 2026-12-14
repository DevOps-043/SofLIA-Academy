"use client";

import { ClipboardCheck, ListChecks } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SessionMetrics } from "../../session-metrics.contract";
import { formatPercent, MetricBar, MetricCard } from "./MetricPrimitives";
import styles from "./SessionMetrics.module.css";

type Practice = SessionMetrics["activities"]["practices"][number];

function MissingSubmitters({ practice }: { practice: Practice }) {
  const { t } = useTranslation("instructor");
  if (!practice.missing_total) return <p className={styles.note}>{t("sessionMetrics.practices.allSubmitted")}</p>;
  const hidden = practice.missing_total - practice.missing.length;
  return <details className={styles.details}>
    <summary>{t("sessionMetrics.practices.missing", { count: practice.missing_total })}</summary>
    <ul className={styles.names}>
      {practice.missing.map(person => <li key={person.id}>{person.name}</li>)}
      {hidden > 0 && <li>{t("sessionMetrics.practices.more", { count: hidden })}</li>}
    </ul>
  </details>;
}

export function PracticesCard({ practices }: { practices: Practice[] }) {
  const { t } = useTranslation("instructor");
  return <MetricCard icon={<ClipboardCheck />} title={t("sessionMetrics.practices.title")} labelledBy="metrics-practices">
    {!practices.length && <p className={styles.note}>{t("sessionMetrics.practices.empty")}</p>}
    {practices.map(practice => <div key={practice.id} className={styles.insightBlock}>
      <ul className={styles.bars}>
        <MetricBar label={practice.title} percent={practice.rate}
          value={`${t("sessionMetrics.practices.submitted", { submitted: practice.submitted, expected: practice.expected })} · ${formatPercent(practice.rate)}`} />
      </ul>
      {practice.mode === "teams" && <p className={styles.note}>{t("sessionMetrics.practices.teams")}</p>}
      <MissingSubmitters practice={practice} />
    </div>)}
  </MetricCard>;
}

export function QuizzesCard({ quizzes }: { quizzes: SessionMetrics["activities"]["quizzes"] }) {
  const { t } = useTranslation("instructor");
  return <MetricCard icon={<ListChecks />} title={t("sessionMetrics.quizzes.title")} labelledBy="metrics-quizzes">
    {!quizzes.length && <p className={styles.note}>{t("sessionMetrics.quizzes.empty")}</p>}
    {quizzes.map(quiz => <div key={quiz.id + (quiz.question_id ?? '')} className={styles.insightBlock}>
      {quiz.title && <small className={styles.note}>{quiz.title}</small>}
      <p className={styles.insightText}><strong>{quiz.question}</strong></p>
      <p className={styles.note}>
        {t("sessionMetrics.quizzes.responses", { count: quiz.responses })} · {quiz.open_answers ? t("sessionMetrics.quizzes.open") : t("sessionMetrics.quizzes.correctRate", { value: formatPercent(quiz.correct_rate) })}
      </p>
      {quiz.open_answers && quiz.responses > 0 && (quiz.open_answers.length
        ? <details><summary>{t("sessionMetrics.quizzes.review")}</summary>
          {quiz.open_answers.map((answer, index) => <p key={index} className={styles.insightText}>{answer}</p>)}
        </details> : <p className={styles.note}>{t("sessionMetrics.quizzes.private")}</p>)}
      <ul className={styles.bars}>
        {quiz.options.map((option, index) => <MetricBar key={index} highlight={option.correct} percent={option.percent}
          label={option.correct ? `${option.label} (${t("sessionMetrics.quizzes.correct")})` : option.label}
          value={`${option.count} · ${formatPercent(option.percent)}`} />)}
      </ul>
    </div>)}
  </MetricCard>;
}
