// The buckets of Supabase Storage that hold the images (HLD §9.2, supabase/config.toml), in a module of their own so
// the local scripts can name them without loading the S3 client.

/** The private bucket of the originals. */
export const ORIGINAL_BUCKET = "media-original";

/** The public bucket of the copies. */
export const COPY_BUCKET = "media-public";
