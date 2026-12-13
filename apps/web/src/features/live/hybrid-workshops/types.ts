import type { HybridPublicationPackage } from "@/lib/course-import/contracts/hybrid-publication-package";

export type PublicationStatus = "RECEIVED" | "APPROVED" | "REJECTED";
export type ReviewDecision = "APPROVED" | "REJECTED";

export interface PublicationItem { publication_id: string; revision: number; title: string; status: PublicationStatus }

export interface HybridReview {
  publication: HybridPublicationPackage;
  status: PublicationStatus;
  canReview: boolean;
  canSchedule: boolean;
  canActivate: boolean;
  courseId: string | null;
}

export type PublicationLesson = HybridPublicationPackage["lessons"][number];
export type LessonActivity = PublicationLesson["activities"][number];
export type SessionPreparation = HybridPublicationPackage["session_preparations"][number];
export type DeliverySession = HybridPublicationPackage["delivery"]["sessions"][number];
