import { z } from "zod";
import { releaseFields } from "./roadmap.ts";
const plannedCard = z.object({
  brief:z.object({audience:z.string().max(10000),problem:z.string().max(10000),outcome:z.string().max(10000),scope:z.string().max(10000)}).optional(),
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(10000),
  criteria: z.string().trim().min(1).max(10000),
  testPlan:z.string().trim().max(10000).default(""),
  phase:z.string().trim().max(100).optional(),
  milestone:z.string().trim().max(100).optional(),
});
export const publishedPlan = z.object({
  requestId: z.uuid(), roadmap: z.string().trim().min(1).max(12000),
  release:releaseFields.optional(), cards: z.array(plannedCard).min(1).max(20),
});
export const assistedPlan=z.object({
  name:z.string().min(1).max(100),audience:z.string().max(1000),problem:z.string().max(2000),success:z.string().max(2000),
  milestones:z.string().max(4000),phases:z.string().max(2000),constraints:z.string().max(2000),cards:z.array(plannedCard).min(1).max(20),
});
export type PublishedPlan = z.output<typeof publishedPlan>;
export type PlannedCard = z.output<typeof plannedCard>;

export function guidedPlanCards(audience: string, problem: string, cards: PlannedCard[]) {
  const reviewedAudience = audience.trim();
  const reviewedProblem = problem.trim();
  if (!reviewedAudience || !reviewedProblem) return null;
  return cards.map((card) => ({
    ...card,
    brief: {
      audience: reviewedAudience,
      problem: reviewedProblem,
      outcome: card.description.trim(),
      scope: card.criteria.trim(),
    },
  }));
}
