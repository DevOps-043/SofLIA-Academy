"use client";

import { Bot, Lock, MessagesSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SessionMetrics } from "../../session-metrics.contract";
import { MetricCard, Stat } from "./MetricPrimitives";
import styles from "./SessionMetrics.module.css";

function Terms({ terms, label }: { terms: { term: string; count: number }[]; label: string }) {
  if (!terms.length) return null;
  return <>
    <p className={styles.subTitle}>{label}</p>
    <ul className={styles.chips}>{terms.map(item => <li key={item.term} className={styles.chip}>{item.term}<span className={styles.count}>{item.count}</span></li>)}</ul>
  </>;
}

export function ChatCard({ chat, summary }: { chat: SessionMetrics["chat"]; summary: string | null }) {
  const { t } = useTranslation("instructor");
  return <MetricCard icon={<MessagesSquare />} title={t("sessionMetrics.chat.title")} labelledBy="metrics-chat">
    <dl className={styles.stats}>
      <Stat label={t("sessionMetrics.chat.messages")} value={chat.messages} />
      <Stat label={t("sessionMetrics.chat.participants")} value={chat.active_participants} />
      <Stat label={t("sessionMetrics.chat.questions")} value={chat.questions} />
    </dl>
    {chat.coverage === "recent" && <p className={styles.note}>{t("sessionMetrics.chat.coverageRecent")}</p>}
    {chat.top_questions.length > 0 && <>
      <p className={styles.subTitle}>{t("sessionMetrics.chat.topQuestions")}</p>
      <ul className={styles.list}>
        {chat.top_questions.map((item, index) => <li key={index}>{item.text}{item.count > 1 && <span className={styles.count}>×{item.count}</span>}</li>)}
      </ul>
    </>}
    <Terms terms={chat.keywords} label={t("sessionMetrics.chat.keywords")} />
    <p className={styles.subTitle}>{t("sessionMetrics.chat.summary")}</p>
    <p className={summary ? styles.insightText : styles.note}>{summary || t("sessionMetrics.chat.summaryHint")}</p>
  </MetricCard>;
}

export function SofliaCard({ soflia }: { soflia: SessionMetrics["soflia"] }) {
  const { t } = useTranslation("instructor");
  const { public: open, private: reserved } = soflia;
  return <MetricCard icon={<Bot />} title={t("sessionMetrics.soflia.title")} labelledBy="metrics-soflia" wide>
    <dl className={styles.stats}>
      <Stat label={t("sessionMetrics.soflia.mentions")} value={open.mentions} hint={t("sessionMetrics.soflia.answered", { count: open.answered })} />
      <Stat label={t("sessionMetrics.soflia.privateQuestions")} value={reserved.questions} />
      <Stat label={t("sessionMetrics.soflia.privateAskers")} value={reserved.askers} />
    </dl>
    {open.recent.length > 0 && <>
      <p className={styles.subTitle}>{t("sessionMetrics.soflia.publicRecent")}</p>
      <ul className={styles.list}>
        {open.recent.map((item, index) => <li key={index}>
          <strong>{item.question}</strong>
          <br /><span className={styles.quote}>{item.answer ?? t("sessionMetrics.soflia.noAnswer")}</span>
        </li>)}
      </ul>
    </>}
    <p className={styles.privacy}><Lock aria-hidden="true" />{t("sessionMetrics.soflia.privacy")}</p>
    {reserved.details_hidden && <p className={styles.note}>{t("sessionMetrics.soflia.hidden")}</p>}
    <Terms terms={reserved.topics} label={t("sessionMetrics.soflia.topics")} />
    {reserved.examples.length > 0 && <>
      <p className={styles.subTitle}>{t("sessionMetrics.soflia.examples")}</p>
      <ul className={styles.list}>{reserved.examples.map((example, index) => <li key={index} className={styles.quote}>«{example}»</li>)}</ul>
    </>}
  </MetricCard>;
}
