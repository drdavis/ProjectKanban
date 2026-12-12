CREATE TABLE "entitlement_manifest_checkpoints" (
	"installation_id" text NOT NULL,
	"issuer" text NOT NULL,
	"audience" text NOT NULL,
	"version" bigint NOT NULL,
	"digest" text NOT NULL,
	CONSTRAINT "entitlement_manifest_scope_pk" PRIMARY KEY("installation_id","issuer","audience"),
	CONSTRAINT "entitlement_manifest_checkpoints_installation_id_nonempty" CHECK (length(btrim("entitlement_manifest_checkpoints"."installation_id")) > 0),
	CONSTRAINT "entitlement_manifest_checkpoints_issuer_nonempty" CHECK (length(btrim("entitlement_manifest_checkpoints"."issuer")) > 0),
	CONSTRAINT "entitlement_manifest_checkpoints_audience_nonempty" CHECK (length(btrim("entitlement_manifest_checkpoints"."audience")) > 0),
	CONSTRAINT "entitlement_manifest_checkpoints_version_safe" CHECK ("entitlement_manifest_checkpoints"."version" > 0 AND "entitlement_manifest_checkpoints"."version" <= 9007199254740991),
	CONSTRAINT "entitlement_manifest_checkpoints_digest_canonical" CHECK ("entitlement_manifest_checkpoints"."digest" ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$')
);
