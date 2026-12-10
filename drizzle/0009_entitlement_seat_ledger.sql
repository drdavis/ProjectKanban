CREATE TABLE "entitlement_installation_reports" (
	"installation_id" text PRIMARY KEY NOT NULL,
	"observed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entitlement_seats" (
	"installation_id" text NOT NULL,
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"owner" boolean DEFAULT false NOT NULL,
	CONSTRAINT "entitlement_seats_installation_id_provider_subject_pk" PRIMARY KEY("installation_id","provider","subject")
);
--> statement-breakpoint
ALTER TABLE "entitlement_seats" ADD CONSTRAINT "entitlement_seats_installation_id_entitlement_installation_reports_installation_id_fk" FOREIGN KEY ("installation_id") REFERENCES "public"."entitlement_installation_reports"("installation_id") ON DELETE cascade ON UPDATE no action;