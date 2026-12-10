// Types for the helpers of git-repos.mjs that TypeScript tests import (tests/scripts/local-supabase.test.ts).
export function tempDir(prefix: string): string;
export function removeTempDirs(): void;
export function writeTool(bin: string, name: string, lines: string[]): void;
export function envWithToolsFirst(bin: string): NodeJS.ProcessEnv;
