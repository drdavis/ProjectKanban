CREATE TABLE "entitlement_revoked_leases" (
	"scope" text NOT NULL,
	"lease_id" text NOT NULL,
	CONSTRAINT "entitlement_revoked_leases_scope_lease_id_pk" PRIMARY KEY("scope","lease_id")
);
--> statement-breakpoint
CREATE TABLE "entitlement_status_ledger" (
	"scope" text PRIMARY KEY NOT NULL,
	"high_time" bigint NOT NULL,
	"clock_blocked" boolean DEFAULT false NOT NULL,
	"epoch" bigint DEFAULT 0 NOT NULL,
	"last_operation" text,
	"license_revoked" boolean DEFAULT false NOT NULL,
	"installation_revoked" boolean DEFAULT false NOT NULL,
	"challenge" text,
	"issued_at" bigint,
	CONSTRAINT "status_epoch_safe" CHECK ("entitlement_status_ledger"."epoch" between 0 and 9007199254740991),
	CONSTRAINT "status_time_safe" CHECK ("entitlement_status_ledger"."high_time" between 0 and 9007199254740991),
	CONSTRAINT "status_challenge_pair" CHECK (("entitlement_status_ledger"."challenge" is null) = ("entitlement_status_ledger"."issued_at" is null))
);
--> statement-breakpoint
ALTER TABLE "entitlement_revoked_leases" ADD CONSTRAINT "entitlement_revoked_leases_scope_entitlement_status_ledger_scope_fk" FOREIGN KEY ("scope") REFERENCES "public"."entitlement_status_ledger"("scope") ON DELETE no action ON UPDATE no action;