// Runs the Postman end-to-end collection with newman and logs every request and response.
//
//   pnpm postman:run                 # API with .env.staging (default)
//   pnpm postman:run --env local     # API with .env.local
//   pnpm postman:run --skip-images   # keep the images already in postman/images
//   pnpm postman:run --brand Fruvivo  # brand name the AI looks for (must match the logo image)
//   pnpm postman:run --face           # also run folder 08 (face search); needs the face images
//   pnpm postman:run --timeout 30000  # per-request timeout in ms (default 60000)
//
// The API (`pnpm dev:staging` or `pnpm dev`) and the jobs server (`pnpm jobs:dev`) must already be running.
// The super admin credentials come from POSTMAN_SUPERADMIN_EMAIL / POSTMAN_SUPERADMIN_PASSWORD in the env file.
//
// Output, in postman/runs/<timestamp>/ (git-ignored):
//   responses.log  every request with its body, the response status, time and body, and the test results
//   summary.txt    totals and the list of failed tests
// Passwords, tokens, signed URL query strings and reward codes are masked. The raw newman report holds them unmasked,
// so it is deleted once the log is written, together with the temporary environment file.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Buffer } from "node:buffer";
import process from "node:process";

/* global fetch */

const args = process.argv.slice(2);
const envName = args.includes("--env") ? args[args.indexOf("--env") + 1] : "staging";
const skipImages = args.includes("--skip-images");
const faceSearch = args.includes("--face");
// Per-request limit. A poll step retries up to 30 times, so a hung connection costs at most 30 x this value.
const requestTimeoutMs = args.includes("--timeout") ? Number(args[args.indexOf("--timeout") + 1]) : 60_000;
const brandName = args.includes("--brand") ? args[args.indexOf("--brand") + 1] : undefined;
const envFile = `.env.${envName}`;
process.loadEnvFile(envFile);

const email = process.env.POSTMAN_SUPERADMIN_EMAIL;
const password = process.env.POSTMAN_SUPERADMIN_PASSWORD;
if (!email || !password) {
  process.stderr.write(
    `POSTMAN_SUPERADMIN_EMAIL and POSTMAN_SUPERADMIN_PASSWORD must be set in ${envFile}.\n`,
  );
  process.exit(2);
}
const baseUrl = process.env.POSTMAN_BASE_URL ?? "http://localhost:3000/api/v1";

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = resolve("postman/runs", stamp);
mkdirSync(runDir, { recursive: true });
const tmpEnv = join(tmpdir(), `festivallens-postman-env-${stamp}.json`);
const rawReport = join(tmpdir(), `festivallens-newman-${stamp}.json`);

function run(cmd, cmdArgs) {
  return spawnSync(cmd, cmdArgs, { stdio: "inherit", shell: process.platform === "win32" }).status ?? 1;
}

// 1. Health check, so a stopped API fails fast instead of timing out request by request.
try {
  const health = await fetch(`${baseUrl}/health`);
  if (!health.ok) throw new Error(`HTTP ${health.status}`);
} catch (err) {
  process.stderr.write(
    `API not reachable at ${baseUrl}/health (${err.message}). Start it with pnpm dev:${envName === "local" ? "" : "staging"}\n`,
  );
  process.exit(2);
}

// 2. Fresh images: the capture time stamped in them must be "now".
if (!skipImages && run("pnpm", ["-s", "postman:images"]) !== 0) process.exit(1);

// Folder 08 uploads these files. Without them newman sends empty bodies and the face steps fail later, unclearly.
const faceImages = ["face-with-photo.jpg", "face-without-photo.jpg", "selfie.jpg"];
const missingFaceImages = faceImages.filter((f) => !existsSync(resolve("postman/images", f)));
if (faceSearch && missingFaceImages.length > 0) {
  process.stderr.write(
    `--face needs ${missingFaceImages.join(", ")} in postman/images. Generate them first:\n` +
      "  pnpm postman:images --photo <scene> --logo <logo> --face-with <a> --face-without <b> --selfie <s>\n" +
      "then run with --skip-images.\n",
  );
  process.exit(2);
}

// 3. Temporary environment with the credentials, outside the repo.
const environment = JSON.parse(readFileSync("postman/FestivalLens.local.postman_environment.json", "utf8"));
const setVar = (key, value) => {
  const entry = environment.values.find((v) => v.key === key);
  if (entry) entry.value = value;
  else environment.values.push({ key, value, enabled: true });
};
setVar("baseUrl", baseUrl);
setVar("superadminEmail", email);
setVar("superadminPassword", password);
if (brandName) setVar("brandName", brandName);
if (faceSearch) {
  setVar("faceSearch", "on");
  if (process.env.FACE_CONSENT_VERSION) setVar("faceConsentVersion", process.env.FACE_CONSENT_VERSION);
}
writeFileSync(tmpEnv, JSON.stringify(environment));

// 4. newman.
let newmanStatus;
try {
  newmanStatus = run("pnpm", [
    "dlx",
    "newman@6",
    "run",
    "postman/FestivalLens.postman_collection.json",
    "-e",
    tmpEnv,
    "--working-dir",
    "postman/images",
    "--reporters",
    "cli,json",
    "--reporter-json-export",
    rawReport,
    "--timeout-request",
    String(requestTimeoutMs),
  ]);
} finally {
  rmSync(tmpEnv, { force: true });
}

// 5. Readable, masked log.
const SECRET_KEYS = /^(password|.*token|apikey|authorization|secret|.*_key)$/i;
const REWARD_CODE = /\b[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-([0-9A-Z]{4})\b/g;
const maskUrl = (s) =>
  s
    .replace(REWARD_CODE, "****-****-****-$1")
    // The scheme is optional: urlOf() writes request URLs as host/path, without it.
    .replace(/((?:https?:\/\/)?[^\s"?]+)\?[^\s"]*/g, (m, base) =>
      /token=|X-Amz-|signature=/i.test(m) ? `${base}?<masked>` : m,
    );
const maskValue = (value) => {
  if (Array.isArray(value)) return value.map(maskValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SECRET_KEYS.test(k) && typeof v === "string" ? "<masked>" : maskValue(v),
      ]),
    );
  }
  return typeof value === "string" ? maskUrl(value) : value;
};
const pretty = (text) => {
  if (!text) return "(empty)";
  try {
    return JSON.stringify(maskValue(JSON.parse(text)), null, 2);
  } catch {
    return maskUrl(
      text.length > 4000 ? `${text.slice(0, 4000)}\n... (${text.length} chars, truncated)` : text,
    );
  }
};
const urlOf = (u) => {
  if (!u) return "";
  if (typeof u === "string") return u;
  const query = (u.query ?? [])
    .filter((q) => !q.disabled)
    .map((q) => `${q.key}=${q.value ?? ""}`)
    .join("&");
  const host = Array.isArray(u.host) ? u.host.join(".") : (u.host ?? "");
  return maskUrl(
    `${host}${u.port ? `:${u.port}` : ""}/${(u.path ?? []).join("/")}${query ? `?${query}` : ""}`,
  );
};
const header = (headers, name) => (headers ?? []).find((h) => h.key.toLowerCase() === name)?.value ?? "";

let report;
try {
  report = JSON.parse(readFileSync(rawReport, "utf8"));
} catch {
  process.stderr.write("newman produced no report.\n");
  process.exit(newmanStatus || 1);
}
rmSync(rawReport, { force: true });

const lines = [`FestivalLens Postman run ${stamp} (env: ${envName}, API: ${baseUrl})`, ""];
const failed = [];
report.run.executions.forEach((ex, i) => {
  const req = ex.request ?? {};
  const res = ex.response;
  lines.push("=".repeat(100));
  lines.push(`#${i + 1}  ${ex.item.name}`);
  lines.push(`${req.method ?? ""} ${urlOf(req.url)}`);
  if (req.body?.mode === "raw" && req.body.raw) lines.push(`Request body:\n${pretty(req.body.raw)}`);
  else if (req.body?.mode === "file") lines.push("Request body: (file upload)");
  if (ex.requestError) {
    const reason = ex.requestError.message ?? ex.requestError.code ?? JSON.stringify(ex.requestError);
    lines.push(`REQUEST ERROR: ${reason}`);
    failed.push(`#${i + 1} ${ex.item.name}: request error ${reason}`);
  }
  if (res) {
    lines.push(`Response: ${res.code} ${res.status ?? ""}  (${res.responseTime} ms)`);
    const type = header(res.header, "content-type");
    const bytes = Buffer.from(res.stream?.data ?? []);
    if (/json|text|csv|problem/i.test(type) || bytes.length === 0)
      lines.push(`Response body:\n${pretty(bytes.toString("utf8"))}`);
    else lines.push(`Response body: ${type || "binary"}, ${bytes.length} bytes`);
  }
  for (const a of ex.assertions ?? []) {
    lines.push(
      `  ${a.error ? "FAIL" : "PASS"}  ${a.assertion}${a.error ? `  -> ${maskUrl(a.error.message)}` : ""}`,
    );
    if (a.error) failed.push(`#${i + 1} ${ex.item.name}: ${a.assertion} -> ${maskUrl(a.error.message)}`);
  }
  lines.push("");
});

const s = report.run.stats;
const summary = [
  `Run ${stamp} (env: ${envName})`,
  `Requests executed: ${report.run.executions.length} (failed requests: ${s.requests.failed})`,
  `Assertions: ${s.assertions.total} total, ${s.assertions.failed} failed`,
  `Duration: ${Math.round((report.run.timings.completed - report.run.timings.started) / 1000)} s`,
  "",
  failed.length ? "Failures:" : "No failures.",
  ...failed,
].join("\n");

writeFileSync(join(runDir, "responses.log"), lines.join("\n"));
writeFileSync(join(runDir, "summary.txt"), `${summary}\n`);
process.stdout.write(`\n${summary}\n\nFull log: ${join(runDir, "responses.log")}\n`);
process.exit(newmanStatus);
