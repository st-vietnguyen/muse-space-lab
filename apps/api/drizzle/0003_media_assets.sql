CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text DEFAULT 'image' NOT NULL,
	"file_name" text NOT NULL,
	"declared_type" text NOT NULL,
	"declared_size" integer NOT NULL,
	"size" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure" text,
	"attempt" integer DEFAULT 0 NOT NULL,
	"processing_started_at" timestamp with time zone,
	"upload_expires_at" timestamp with time zone NOT NULL,
	"width" integer,
	"height" integer,
	"is_soft" boolean DEFAULT false NOT NULL,
	"variants" jsonb,
	"variants_size" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_kind_check" CHECK ("media_assets"."kind" in ('image')),
	CONSTRAINT "media_assets_declared_type_check" CHECK ("media_assets"."declared_type" in ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "media_assets_declared_size_check" CHECK ("media_assets"."declared_size" between 1 and 20971520),
	CONSTRAINT "media_assets_status_check" CHECK ("media_assets"."status" in ('pending', 'processing', 'ready', 'failed')),
	CONSTRAINT "media_assets_failure_check" CHECK ("media_assets"."failure" in ('not-uploaded', 'unsupported-type', 'type-mismatch', 'unreadable', 'too-large', 'too-many-pixels', 'too-small', 'over-quota', 'processing-failed')),
	CONSTRAINT "media_assets_attempt_check" CHECK ("media_assets"."attempt" >= 0),
	CONSTRAINT "media_assets_variants_check" CHECK (("media_assets"."variants" is not null) = ("media_assets"."status" = 'ready')),
	CONSTRAINT "media_assets_processing_started_at_check" CHECK ("media_assets"."status" <> 'processing' or "media_assets"."processing_started_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_assets_owner_id_index" ON "media_assets" USING btree ("owner_id");