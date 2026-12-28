import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const prefix = "deploy/storefront-vps/";
const compose = readFileSync(`${prefix}compose.yaml`, "utf8");
for (const contract of [
  "127.0.0.1:3031:3000", "read_only: true", "no-new-privileges:true",
  "mem_limit: 768m", "pids_limit: 256", "max-size: \"10m\"",
  "/etc/khanect/perfume-aura-storefront.env", "b.commit!==process.env.EXPECTED_SOURCE_SHA",
]) assert.ok(compose.includes(contract), `missing isolation contract: ${contract}`);
assert.doesNotMatch(compose, /docker.sock|privileged:|3020:|perfume-aura-ops.env/);
const previewCompose = readFileSync(`${prefix}compose.preview.yaml`, "utf8");
assert.ok(previewCompose.includes('STOREFRONT_OPS_PRICES: "false"'));
// Not a release lock: the website follows Ops prices (COM-ADR-037).
assert.ok(compose.includes('STOREFRONT_OPS_PRICES: "true"'));
// Published with owner approval; checkout stays closed below.
assert.ok(compose.includes('STOREFRONT_POLICIES_PUBLISHED: "true"'));
assert.ok(previewCompose.includes('STOREFRONT_POLICIES_PUBLISHED: "false"'));
// Customer accounts are open with owner approval; nothing can be bought yet.
assert.ok(compose.includes('STOREFRONT_CUSTOMER_AUTH_ENABLED: "true"'));
assert.ok(previewCompose.includes('STOREFRONT_CUSTOMER_AUTH_ENABLED: "false"'));
for (const flag of ["INQUIRIES_ENABLED", "PREVIEW_CATALOG", "PUBLIC_RELEASE", "CHECKOUT_RELEASE_APPROVED"])
  assert.ok(compose.includes(`STOREFRONT_${flag}: "false"`));

// Run the real container check against a stand-in for the app: it passes only
// for the exact release with a database that answers.
const healthcheck = compose.match(/- node\n\s+- -e\n\s+- (.+)\n/)?.[1];
assert.ok(healthcheck, "container health command must exist");
for (const { commit, ready, healthy } of [
  { commit: "a", ready: 200, healthy: true },
  { commit: "b", ready: 200, healthy: false },
  { commit: "a", ready: 503, healthy: false },
  { commit: "a", ready: 404, healthy: false },
]) {
  const app = createServer((request, response) => {
    const isVersion = request.url === "/api/health/version";
    response.statusCode = isVersion ? 200 : request.url === "/api/health/ready" ? ready : 500;
    response.end(JSON.stringify(isVersion ? { status: "ok", commit: commit.repeat(40) } : {}));
  });
  await once(app.listen(0, "127.0.0.1"), "listening");
  const check = spawn(process.execPath, ["-e", healthcheck.replace("127.0.0.1:3000", `127.0.0.1:${app.address().port}`)], {
    env: { ...process.env, EXPECTED_SOURCE_SHA: "a".repeat(40) },
    stdio: "ignore",
  });
  const [exitCode] = await once(check, "exit");
  app.close();
  assert.equal(exitCode, healthy ? 0 : 1, `release ${commit}, database check ${ready}`);
}

const sshCommand = `${prefix}deploy-ssh.sh`;
for (const command of ["", "bash", "deploy main latest", "probe; id", `deploy ${"a".repeat(40)} sha256:${"b".repeat(64)} extra`, `deploy ${"a".repeat(40)} sha256:${"b".repeat(64)}\nid`]) {
  const result = spawnSync("bash", [sshCommand], { env: { ...process.env, SSH_ORIGINAL_COMMAND: command }, encoding: "utf8" });
  assert.equal(result.status, 2, `must reject ${JSON.stringify(command)}`);
}
const probe = spawnSync("bash", [sshCommand], { env: { ...process.env, SSH_ORIGINAL_COMMAND: "probe" }, encoding: "utf8" });
assert.equal(probe.status, 0);
assert.equal(probe.stdout.trim(), "perfume-aura-storefront-deploy-ready");
const root = readFileSync(`${prefix}deploy-root.sh`, "utf8");
for (const contract of ["flock -w 900", "--network none", "m.source.dirty, false", 'compose "$state/current.env"', "--wait --wait-timeout 150"])
  assert.ok(root.includes(contract), `missing root deployment contract: ${contract}`);
assert.doesNotMatch(root, /eval |source \"|docker (system|volume) prune|perfume-aura-ops/);
const rejectedCandidate = root.match(/if ! compose "\$candidate"; then\n[\s\S]*?\nfi/);
assert.ok(rejectedCandidate, "candidate failure branch must exist");
// Execute the real failure branch with harmless command doubles, never Docker.
for (const hasAcceptedImage of [false, true]) {
  const state = mkdtempSync(join(tmpdir(), "storefront-rejection-test-"));
  try {
    if (hasAcceptedImage) writeFileSync(join(state, "current.env"), "fixture\n");
    const result = spawnSync("bash", ["-c", `
      set -euo pipefail
      state=$1
      candidate=candidate-fixture
      stack=compose-fixture
      compose() { printf 'compose:%s\\n' "$1"; [[ "$1" != "$candidate" ]]; }
      docker() { printf 'docker:%s\\n' "$*"; }
      ${rejectedCandidate[0]}
    `, "test", state], { encoding: "utf8" });
    assert.equal(result.status, 1);
    if (hasAcceptedImage) {
      assert.ok(result.stdout.includes(`compose:${state}/current.env`));
      assert.doesNotMatch(result.stdout, /docker:/);
    } else {
      assert.match(result.stdout, /docker:compose --env-file candidate-fixture -f compose-fixture stop app/);
    }
  } finally {
    rmSync(state, { recursive: true });
  }
}

// Run the real maintenance script with a stand-in for curl and a fixture secret.
const maintenance = readFileSync(`${prefix}maintenance.sh`, "utf8");
const service = readFileSync(`${prefix}perfume-aura-storefront-maintenance.service`, "utf8");
const jobs = service.match(/^ExecStart=\/usr\/local\/sbin\/perfume-aura-storefront-maintenance (.+)$/m)?.[1]?.split(" ") ?? [];
assert.deepEqual(jobs, ["reconcile-payments", "expire-checkouts", "reconcile-refunds", "send-order-emails"]);
for (const job of jobs)
  assert.ok(existsSync(`apps/storefront/app/api/internal/${job}/route.ts`), `no such maintenance job: ${job}`);
const box = mkdtempSync(join(tmpdir(), "storefront-maintenance-test-"));
try {
  const secret = "fixture-only-".padEnd(40, "0");
  const runMaintenance = (environment, args) => {
    writeFileSync(join(box, "env"), environment);
    writeFileSync(join(box, "curl"), `#!/usr/bin/env bash\nprintf 'args:%s\\n' "$*"; cat\n[[ "$*" != *expire-checkouts* ]]\n`, { mode: 0o755 });
    const script = maintenance
      .replace("/etc/khanect/perfume-aura-storefront.env", join(box, "env"))
      .replace("export PATH=", `export PATH=${box}:`);
    return spawnSync("bash", ["-c", script, "maintenance", ...args], { encoding: "utf8" });
  };
  const result = runMaintenance(`OTHER=1\nSTOREFRONT_MAINTENANCE_SECRET=${secret}\n`, jobs);
  const calls = result.stdout.split("\n").filter((line) => line.startsWith("args:"));
  assert.equal(calls.length, jobs.length, "every job runs after one fails");
  assert.ok(calls.every((call) => !call.includes(secret)), "the secret must not be an argument");
  assert.ok(result.stdout.includes(`header = "Authorization: Bearer ${secret}"`));
  assert.equal(result.status, 1, "one failed job fails the unit");
  assert.equal(runMaintenance(`STOREFRONT_MAINTENANCE_SECRET=${secret}\n`, ["reconcile-payments"]).status, 0);
  for (const quote of ["'", '"']) {
    const quoted = runMaintenance(`STOREFRONT_MAINTENANCE_SECRET=${quote}${secret}${quote}\n`, ["reconcile-payments"]);
    assert.equal(quoted.status, 0, "a quoted secret works");
    assert.ok(quoted.stdout.includes(`header = "Authorization: Bearer ${secret}"`), "the quotes are not sent");
  }
  assert.equal(runMaintenance(`STOREFRONT_MAINTENANCE_SECRET='${secret}"\n`, ["reconcile-payments"]).status, 2);
  assert.equal(runMaintenance("STOREFRONT_MAINTENANCE_SECRET=''\n", ["reconcile-payments"]).status, 2);
  assert.equal(runMaintenance("OTHER=1\n", jobs).status, 2);
  assert.equal(runMaintenance(`STOREFRONT_MAINTENANCE_SECRET=${secret}\n`, ["../x"]).status, 2);
} finally {
  rmSync(box, { recursive: true });
}
console.log("storefront VPS contract ok");
