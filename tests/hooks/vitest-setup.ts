// The setup file of every test process (vitest.config.ts); why: git-variables.ts.
import { dropGitVariables, NO_GIT_CONFIG_FILES } from "./git-variables.js";

dropGitVariables(process.env);
Object.assign(process.env, NO_GIT_CONFIG_FILES);
