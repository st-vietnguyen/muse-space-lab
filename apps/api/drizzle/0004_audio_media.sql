ALTER TABLE "media_assets" DROP CONSTRAINT "media_assets_kind_check";--> statement-breakpoint
ALTER TABLE "media_assets" DROP CONSTRAINT "media_assets_declared_type_check";--> statement-breakpoint
ALTER TABLE "media_assets" DROP CONSTRAINT "media_assets_failure_check";--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_duration_ms_check" CHECK (("media_assets"."duration_ms" is not null) = ("media_assets"."kind" = 'audio' and "media_assets"."status" = 'ready'));--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_audio_dimensions_check" CHECK ("media_assets"."kind" <> 'audio' or ("media_assets"."width" is null and "media_assets"."height" is null));--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_kind_check" CHECK ("media_assets"."kind" in ('image', 'audio'));--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_declared_type_check" CHECK ("media_assets"."declared_type" in ('image/jpeg', 'image/png', 'image/webp', 'audio/mpeg', 'audio/mp4'));--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_failure_check" CHECK ("media_assets"."failure" in ('not-uploaded', 'unsupported-type', 'type-mismatch', 'unreadable', 'too-large', 'too-many-pixels', 'too-small', 'over-quota', 'too-long', 'processing-failed'));