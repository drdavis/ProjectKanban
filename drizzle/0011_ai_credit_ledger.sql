CREATE TABLE "ai_credit_accounts" (
	"account_id" text PRIMARY KEY NOT NULL,
	"balance" bigint NOT NULL,
	CONSTRAINT "ai_credit_account_nonblank" CHECK (length(btrim("ai_credit_accounts"."account_id")) > 0),
	CONSTRAINT "ai_credit_account_balance" CHECK ("ai_credit_accounts"."balance" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "ai_credit_debits" (
	"account_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "ai_credit_debits_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"offer_id" text NOT NULL,
	"credits" bigint NOT NULL,
	"date" date NOT NULL,
	"rate" jsonb NOT NULL,
	"balance_after" bigint NOT NULL,
	CONSTRAINT "ai_credit_debits_account_id_operation_id_pk" PRIMARY KEY("account_id","operation_id"),
	CONSTRAINT "ai_credit_operation_nonblank" CHECK (length(btrim("ai_credit_debits"."operation_id")) > 0),
	CONSTRAINT "ai_credit_debit_quantity" CHECK ("ai_credit_debits"."credits" between 1 and 9007199254740991),
	CONSTRAINT "ai_credit_debit_balance" CHECK ("ai_credit_debits"."balance_after" between 0 and 9007199254740991),
	CONSTRAINT "ai_credit_debit_rate" CHECK (coalesce(length(btrim("ai_credit_debits"."rate"->>'costVersion')), 0) > 0)
);
--> statement-breakpoint
ALTER TABLE "ai_credit_debits" ADD CONSTRAINT "ai_credit_debits_account_id_ai_credit_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ai_credit_accounts"("account_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_credit_history" ON "ai_credit_debits" USING btree ("account_id","sequence");--> statement-breakpoint
CREATE INDEX "ai_credit_rate_version" ON "ai_credit_debits" USING btree ("account_id","offer_id",("rate"->>'costVersion'));