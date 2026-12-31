import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Spec 007b FR-011, FR-013: a realistic room's files keep addresses of their own, even the small ones, so each is
// loaded, cached and counted as a file; every other asset follows Vite's own inline limit.
const ROOM_FILES_FOLDER = "/packages/gallery-engine/src/rooms/";

export default defineConfig({
  plugins: [react()],
  preview: { port: 4173, strictPort: true },
  build: { assetsInlineLimit: (filePath) => (filePath.includes(ROOM_FILES_FOLDER) ? false : undefined) },
});
