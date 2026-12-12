import {validatePricingSnapshot} from "../scripts/check-pricing.mjs";

export interface CreditUsage {
  readonly operationId: string;
  readonly provider: string;
  readonly model: string;
  readonly offerId: string;
  readonly credits: number;
}

export interface CreditPricing {
  readonly schemaVersion: 1;
  readonly costVersion: string;
  readonly currency: "USD";
  readonly effectiveOn: string;
  readonly validThrough: string;
  readonly offers: readonly {
    readonly kind: "plan" | "ai-credit-pack";
    readonly id: string;
    readonly priceCents: number;
    readonly costCents: number;
    readonly costBasis: string;
  }[];
}

interface PackRate {
  readonly costVersion: string;
  readonly effectiveOn: string;
  readonly validThrough: string;
  readonly creditsPerPack: number;
  readonly priceCents: number;
  readonly costCents: number;
  readonly costBasis: string;
  readonly marginCents: number;
  readonly inTargetBand: boolean;
}

export interface CreditDebit extends CreditUsage {
  readonly date: string;
  readonly rate: PackRate;
  readonly balanceAfter: number;
}

export function creditIdentifier(value: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Credit identifiers must be nonblank");
  if (!value.isWellFormed() || value.includes("\0")) throw new Error("Invalid credit identifier");
  return value.trim();
}

export function normalizeCreditUsage(usage: CreditUsage): CreditUsage {
  const operationId = creditIdentifier(usage.operationId);
  const offerId = creditIdentifier(usage.offerId);
  const provider = creditIdentifier(usage.provider);
  const model = creditIdentifier(usage.model);
  const credits = usage.credits;
  if (!Number.isSafeInteger(credits) || credits <= 0) throw new Error("Invalid credit quantity");
  return {operationId, offerId, provider, model, credits};
}

export function verifyCreditRetry(usage: CreditUsage, prior: CreditDebit): CreditDebit {
  if (prior.credits !== usage.credits || prior.offerId !== usage.offerId
    || prior.provider !== usage.provider || prior.model !== usage.model) {
    throw new Error("Operation ID conflicts with recorded usage");
  }
  return prior;
}

/** One offline account. The operation ID identifies usage independently of later price revisions. */
export class AiCreditMeter {
  #balance: number;
  #debits = new Map<string, CreditDebit>();
  #rates = new Map<string, PackRate>();

  constructor(openingCredits: number) {
    if (!Number.isSafeInteger(openingCredits) || openingCredits < 0) throw new Error("Invalid opening balance");
    this.#balance = openingCredits;
  }

  get balance(): number {
    return this.#balance;
  }

  get history(): readonly CreditDebit[] {
    return Array.from(this.#debits.values());
  }

  debit(usage: CreditUsage, pricing: CreditPricing, creditsPerPack: number, date: string): CreditDebit {
    const normalized = normalizeCreditUsage(usage);
    const {operationId, offerId, provider, model, credits} = normalized;

    const prior = this.#debits.get(operationId);
    if (prior) return verifyCreditRetry(normalized, prior);

    if (!Number.isSafeInteger(creditsPerPack) || creditsPerPack <= 0) throw new Error("Invalid credits per pack");
    const results = validatePricingSnapshot(pricing, date);
    const index = pricing.offers.findIndex(offer => offer.id.trim() === offerId && offer.kind === "ai-credit-pack");
    if (index < 0) throw new Error("Unknown AI credit pack");
    const {costCents, costBasis} = pricing.offers[index];
    const {priceCents, marginCents, inTargetBand} = results[index];
    const rate = Object.freeze({
      costVersion: pricing.costVersion.trim(),
      effectiveOn: pricing.effectiveOn,
      validThrough: pricing.validThrough,
      creditsPerPack, priceCents, costCents, costBasis, marginCents, inTargetBand,
    });
    const rateKey = JSON.stringify([offerId, rate.costVersion]);
    const previousRate = this.#rates.get(rateKey);
    if (previousRate && JSON.stringify(previousRate) !== JSON.stringify(rate)) {
      throw new Error("Pack economics changed without a new cost version");
    }
    if (credits > this.#balance) throw new Error("Insufficient AI credits");

    const receipt = Object.freeze({
      operationId, provider, model, offerId, credits, date, rate, balanceAfter: this.#balance - credits,
    });
    this.#rates.set(rateKey, rate);
    this.#debits.set(operationId, receipt);
    this.#balance = receipt.balanceAfter;
    return receipt;
  }
}
