import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { activity, cards, products } from "./schema";
import { RequestError, saveCard } from "./card-write";
import { readQualityPolicy } from "./quality-policy-store";
import { cardFields } from "./workflow";
import type { Transaction } from "./product-access";

const decision = z.object({
  action: z.literal("task.review"),
  productId: z.uuid(),
  cardId: z.uuid(),
  revision: z.number().int().nonnegative(),
  approved: z.boolean(),
  feedback: z.string().trim().max(4000).default(""),
}).refine(input => input.approved || input.feedback.length > 0);

// Called only by the authenticated web route, with the product row locked.
// A retry with the previous revision cannot approve a later submission.
export async function reviewTask(tx: Transaction, product: typeof products.$inferSelect, actor: string, raw: unknown) {
  if (actor !== product.owner) throw new RequestError("Only the board owner can review tasks.", 403);
  const input = decision.parse(raw);
  if (input.productId !== product.id) throw new RequestError("Board not found.", 404);
  if (input.revision !== product.revision) throw new RequestError("The board changed. Refresh before reviewing.", 409);
  const [card] = await tx.select().from(cards).where(and(eq(cards.productId, product.id), eq(cards.id, input.cardId)));
  if (!card) throw new RequestError("Task not found.", 404);
  if (card.kind !== "development" || (await readQualityPolicy(tx, product.id)).workType !== "tasks")
    throw new RequestError("This review is only available on task boards.");
  if (card.status !== "Review") throw new RequestError("This task is no longer awaiting approval.", 409);

  const status = input.approved ? "Done" : "In Progress";
  await saveCard(tx, product.id, actor, cardFields.parse({...card, execution:card.execution ?? undefined, status}), card.id);
  const revision = product.revision + 1;
  const review = {cardId:card.id, approved:input.approved, feedback:input.feedback, revision};
  const text = [input.approved ? "Approved" : "Changes requested", input.feedback].filter(Boolean).join("\n");
  const event = {productId:product.id, actor, createdAt:sql`clock_timestamp()`};
  await tx.insert(activity).values([
    {...event, action:"Task review", after:review},
    {...event, action:"Comment", after:{cardId:card.id, text, mentions:[]}},
  ]);
  const recipient = card.execution?.work?.assigneeId;
  if (recipient && recipient !== actor) {
    await tx.insert(activity).values({...event, action:"Private notification", after:{recipient, cardId:card.id, text}});
  }
  await tx.update(products).set({revision}).where(eq(products.id, product.id));
  return {ok:true, revision, status};
}
