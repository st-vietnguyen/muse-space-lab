import {
  AUDIO_MAX_BYTES,
  type AudioCopy,
  AudioType,
  type AudioVariant,
  ContentLanguage,
  ExhibitionStatus,
  IMAGE_MAX_BYTES,
  type ImageCopy,
  ImageType,
  type ImageVariant,
  MediaFailure,
  MediaKind,
  MediaStatus,
  Role,
  RoomTemplate,
} from "@musespace/contracts";
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// The Drizzle schema. Each table is declared with `.enableRLS()` and no policy (spec 008). A named value is a text
// column with a check, not a Postgres enum type: a new type would carry PUBLIC's default `USAGE` grant (plan 009, "The
// creator store").

/** A text value as an SQL literal, for a column's check: `'a'`. */
const sqlTextOf = (value: string) => `'${value}'`;

/** The values of a string enum as an SQL list, for a column's check: `'a', 'b'`. */
const sqlValuesOf = (values: Record<string, string>) => sql.raw(Object.values(values).map(sqlTextOf).join(", "));

/** A person the server has recognised, keyed by the sign-in service's user id (no foreign key into `auth`, ADR-008). */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    role: text("role").$type<Role>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("users_role_check", sql`${table.role} in (${sqlValuesOf(Role)})`)],
).enableRLS();

/** An email the owner has invited, in its one form (`emailSchema`). */
export const invitations = pgTable(
  "invitations",
  {
    email: text("email").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("invitations_email_check", sql`${table.email} = lower(btrim(${table.email}))`)],
).enableRLS();

/**
 * A creator's exhibition (spec 010). A deleted one keeps its row, with the time of its deletion in `deleted_at`
 * (FR-006). No cascade from `users`: the app never deletes a user (HLD §8.4).
 */
export const exhibitions = pgTable(
  "exhibitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    title: text("title").notNull(),
    description: text("description").notNull(),
    lang: text("lang").$type<ContentLanguage>().notNull(),
    template: text("template").$type<RoomTemplate>().notNull(),
    status: text("status").$type<ExhibitionStatus>().notNull().default(ExhibitionStatus.Draft),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check("exhibitions_lang_check", sql`${table.lang} in (${sqlValuesOf(ContentLanguage)})`),
    check("exhibitions_template_check", sql`${table.template} in (${sqlValuesOf(RoomTemplate)})`),
    check("exhibitions_status_check", sql`${table.status} in (${sqlValuesOf(ExhibitionStatus)})`),
    check("exhibitions_revision_check", sql`${table.revision} >= 1`),
    index("exhibitions_owner_id_index").on(table.ownerId),
  ],
).enableRLS();

/** One copy of a ready image as `media_assets.variants` holds it: its key in the public bucket and its size. */
export type StoredImageCopy = Omit<ImageCopy, "url"> & { key: string };

/** The copy of a ready narration file as `media_assets.variants` holds it: its key in the public bucket (spec 012). */
export type StoredAudioCopy = Omit<AudioCopy, "url"> & { key: string };

/**
 * A creator's uploaded file (spec 011, spec 012, HLD §8.1): an image or narration audio, waiting for its upload,
 * processing, ready or failed.
 * `size` is the original's real size, stored from the confirm on; `variants` holds the copies, exactly when ready (FR-012);
 * a processing row always has its start, so it times out (FR-006). The times compared are written from the server's
 * clock. No cascade from `users`: the app never deletes a user (HLD §8.4).
 */
export const mediaAssets = pgTable(
  "media_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    kind: text("kind").$type<MediaKind>().notNull().default(MediaKind.Image),
    fileName: text("file_name").notNull(),
    declaredType: text("declared_type").$type<ImageType | AudioType>().notNull(),
    declaredSize: integer("declared_size").notNull(),
    size: integer("size"),
    status: text("status").$type<MediaStatus>().notNull().default(MediaStatus.Pending),
    failure: text("failure").$type<MediaFailure>(),
    attempt: integer("attempt").notNull().default(0),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    uploadExpiresAt: timestamp("upload_expires_at", { withTimezone: true }).notNull(),
    width: integer("width"),
    height: integer("height"),
    isSoft: boolean("is_soft").notNull().default(false),
    variants: jsonb("variants").$type<Record<ImageVariant, StoredImageCopy> | Record<AudioVariant, StoredAudioCopy>>(),
    variantsSize: integer("variants_size").notNull().default(0),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("media_assets_kind_check", sql`${table.kind} in (${sqlValuesOf(MediaKind)})`),
    check(
      "media_assets_declared_type_check",
      sql`${table.declaredType} in (${sqlValuesOf({ ...ImageType, ...AudioType })})`,
    ),
    check(
      "media_assets_declared_size_check",
      sql`${table.declaredSize} between 1 and ${sql.raw(String(Math.max(IMAGE_MAX_BYTES, AUDIO_MAX_BYTES)))}`,
    ),
    check("media_assets_status_check", sql`${table.status} in (${sqlValuesOf(MediaStatus)})`),
    check("media_assets_failure_check", sql`${table.failure} in (${sqlValuesOf(MediaFailure)})`),
    check("media_assets_attempt_check", sql`${table.attempt} >= 0`),
    check(
      "media_assets_variants_check",
      sql`(${table.variants} is not null) = (${table.status} = ${sql.raw(sqlTextOf(MediaStatus.Ready))})`,
    ),
    check(
      "media_assets_processing_started_at_check",
      sql`${table.status} <> ${sql.raw(sqlTextOf(MediaStatus.Processing))} or ${table.processingStartedAt} is not null`,
    ),
    // A length exactly on a ready audio file, and never a width or height on audio (spec 012 FR-005, FR-014).
    check(
      "media_assets_duration_ms_check",
      sql`(${table.durationMs} is not null) = (${table.kind} = ${sql.raw(sqlTextOf(MediaKind.Audio))} and ${table.status} = ${sql.raw(sqlTextOf(MediaStatus.Ready))})`,
    ),
    check(
      "media_assets_audio_dimensions_check",
      sql`${table.kind} <> ${sql.raw(sqlTextOf(MediaKind.Audio))} or (${table.width} is null and ${table.height} is null)`,
    ),
    index("media_assets_owner_id_index").on(table.ownerId),
  ],
).enableRLS();
