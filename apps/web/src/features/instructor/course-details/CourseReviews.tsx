"use client";

import { useTranslation } from "react-i18next";
import { Star } from "lucide-react";
import { liveDate } from "@/features/live/client";
import inLive from "@/features/live/in-live/InLive.module.css";
import type { CourseReviews as Reviews } from "./types";
import styles from "../workspace/Workspace.module.css";

const MAX_RATING = 5;

export function CourseReviews({ reviews }: { reviews: Reviews["reviews"] }) {
  const { t } = useTranslation("instructor");

  if (!reviews.length) {
    return (
      <div className={inLive.emptyState}>
        <div className={inLive.emptyContent}>
          <span className={inLive.emptyIcon} aria-hidden="true"><Star /></span>
          <h3>{t("workspace.detail.noReviews", "Este curso aún no tiene reseñas publicadas.")}</h3>
        </div>
      </div>
    );
  }

  return (
    <section className={styles.reviewGrid} aria-label={t("workspace.detail.reviews", "Reseñas publicadas")}>
      {reviews.map((review, index) => (
        <article key={review.review_id} className={styles.review} style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
          <div className={styles.stars} role="img" aria-label={t("workspace.detail.rating", { rating: review.rating, defaultValue: "{{rating}} / 5" })}>
            {Array.from({ length: MAX_RATING }, (_, star) => (
              <Star key={star} className={star < review.rating ? undefined : styles.starEmpty} fill={star < review.rating ? "currentColor" : "none"} aria-hidden="true" />
            ))}
          </div>
          {review.review_title && <h3>{review.review_title}</h3>}
          <p>{review.review_content}</p>
          {review.created_at && <time dateTime={review.created_at}>{liveDate(review.created_at)}</time>}
        </article>
      ))}
    </section>
  );
}
