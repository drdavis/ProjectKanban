import {validatePricingSnapshot} from "../scripts/check-pricing.mjs";

interface CreditUsage {
  readonly operationId: string;
  readonly provider: string;
  readonly model: string;
  readonly offerId: string;
  readonly credits: number;
}

interface CreditPricing {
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

function identifier(value: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Credit identifiers must be nonblank");
  return value.trim();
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
    const operationId = identifier(usage.operationId);
    const offerId = identifier(usage.offerId);
    const provider = identifier(usage.provider);
    const model = identifier(usage.model);
    const credits = usage.credits;
    if (!Number.isSafeInteger(credits) || credits <= 0) throw new Error("Invalid credit quantity");

    const prior = this.#debits.get(operationId);
    if (prior) {
      if (prior.credits !== credits || prior.offerId !== offerId || prior.provider !== provider || prior.model !== model) {
        throw new Error("Operation ID conflicts with recorded usage");
      }
      return prior;
    }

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
