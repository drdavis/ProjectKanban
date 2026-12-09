type OrderedCard = {
  id: string;
  kind: string;
  status: string;
};

/**
 * Mirrors a pending server move in the rendered card list. The server remains
 * authoritative for positions; this only prevents a valid drop from jumping
 * back to its old column while that request is in flight.
 */
export function optimisticCardMove<Card extends OrderedCard>(cards: Card[], cardId: string, status: string, beforeId: string | null) {
  const moving = cards.find((card) => card.id === cardId);
  if (!moving) return cards;

  const remaining = cards.filter((card) => card.id !== cardId);
  const moved = {...moving, status};
  const beforeIndex = beforeId ? remaining.findIndex((card) => card.id === beforeId && card.kind === moving.kind && card.status === status) : -1;
  if (beforeIndex >= 0) {
    remaining.splice(beforeIndex, 0, moved);
    return remaining;
  }

  let lastDestinationIndex = -1;
  for (const [index, card] of remaining.entries()) {
    if (card.kind === moving.kind && card.status === status) lastDestinationIndex = index;
  }
  const insertionIndex = lastDestinationIndex >= 0 ? lastDestinationIndex + 1 : remaining.length;
  remaining.splice(insertionIndex, 0, moved);
  return remaining;
}

export async function saveCardMove<Snapshot>(
  save: () => Promise<unknown>,
  refresh: () => Promise<Snapshot>,
  rollback: () => void,
): Promise<Snapshot | undefined> {
  try {
    await save();
  } catch (error) {
    rollback();
    throw error;
  }

  // A refresh failure cannot undo a write the server already confirmed.
  return refresh().catch(() => undefined);
}
