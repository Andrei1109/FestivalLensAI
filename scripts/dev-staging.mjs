// Starts `next dev` with the variables from .env.staging.
// `node --env-file` cannot be used: Next forwards execArgv through NODE_OPTIONS, where it is not allowed.
// Variables already in process.env win over .env files in Next, so staging values take precedence over .env.local.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";

process.loadEnvFile(".env.staging");
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});
child.on("exit", (code) => process.exit(code ?? 1));
