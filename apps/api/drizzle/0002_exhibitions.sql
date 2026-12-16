CREATE TABLE "exhibitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"lang" text NOT NULL,
	"template" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "exhibitions_lang_check" CHECK ("exhibitions"."lang" in ('en', 'vi')),
	CONSTRAINT "exhibitions_template_check" CHECK ("exhibitions"."template" in ('minimal@1')),
	CONSTRAINT "exhibitions_status_check" CHECK ("exhibitions"."status" in ('draft', 'published', 'unpublished')),
	CONSTRAINT "exhibitions_revision_check" CHECK ("exhibitions"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "exhibitions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD CONSTRAINT "exhibitions_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exhibitions_owner_id_index" ON "exhibitions" USING btree ("owner_id");