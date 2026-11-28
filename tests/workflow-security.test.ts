import { readFileSync, readdirSync } from "node:fs";
import { it, expect } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
it("uses Node 26 build tooling while retaining Node 24 Action compatibility jobs", () => {
  const pin = read(".node-version").trim();
  expect(pin).toMatch(/^26\.\d+\.\d+$/);
  const manifest = JSON.parse(read("package.json"));
  expect(manifest.engines.node).toContain(`>=${pin}`);
  expect(manifest.engines.node).toContain(">=24.0.0 <25.0.0");
  const ci = read(".github/workflows/ci.yml");
  const [quality, crossPlatform] = ci.split("  cross-platform:");
  expect(quality).toContain("node-version-file: .node-version");
  expect(quality).toContain("npm install --global corepack@0.36.0");
  expect(quality!.indexOf("npm install --global corepack@0.36.0")).toBeLessThan(
    quality!.indexOf("corepack enable"),
  );
  expect(crossPlatform).toMatch(/node-version:\s*["']24\.21\.0["']/);
  expect(crossPlatform).toContain(
    "pnpm exec vitest run tests/action.test.ts tests/bundle.test.ts",
  );
});
it("pins all external Actions and forbids privileged triggers, artifacts, and releases", () => {
  for (const file of readdirSync(".github/workflows")) {
    const s = read(".github/workflows/" + file);
    for (const [, ref] of s.matchAll(/uses:\s+(\S+)/g))
      if (ref !== "./") expect(ref).toMatch(/@[a-f0-9]{40}$/);
    expect(s).not.toMatch(
      /pull_request_target|upload-artifact|git tag|gh release/,
    );
    expect(s).toContain("contents: read");
    expect(s).toContain("timeout-minutes:");
  }
});
it("limits Sandbox mutations to manual constrained workflow", () => {
  const s = read(".github/workflows/sandbox-smoke.yml");
  expect(s).toContain("workflow_dispatch:");
  expect(s).not.toMatch(/pull_request:|push:|schedule:|release:/);
  expect(s).toContain(
    "options: [success, failure, nonterminating, rate-limit, create-error]",
  );
  expect(s).toContain("RUN-COMMERCEKIT-SANDBOX-BUILD");
  expect(s).toContain("cancel-in-progress: false");
  expect(s).toContain("if: ${{ always() }}");
  expect(s).toContain("api-base-url: https://ccv2.sandbox.commercekit.tools");
  expect(s).toContain("uses: ./");
  expect(read("scripts/sandbox/prepare.mjs")).toContain(
    "RUN-COMMERCEKIT-SANDBOX-BUILD",
  );
});
it("CI is offline for contracts and never invokes Sandbox scripts", () => {
  const s = read(".github/workflows/ci.yml");
  expect(s).not.toMatch(/sandbox|oauth/);
  expect(s).toContain("pnpm quality");
  const p = JSON.parse(read("package.json"));
  expect(p.scripts.quality).not.toContain("update");
  expect(p.private).toBe(true);
  expect(p.packageManager).toBe("pnpm@12.6.0");
});
it("metadata contains exactly approved inputs and outputs and node24", () => {
  const s = read("action.yml");
  const keys = (text: string) =>
    [...text.matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  expect(keys(s.split("inputs:")[1]!.split("outputs:")[0]!)).toEqual([
    "token-endpoint",
    "client-id",
    "client-secret",
    "resource",
    "subscription-code",
    "branch",
    "build-name",
    "application-code",
    "api-base-url",
    "poll-interval-seconds",
    "timeout-minutes",
  ]);
  expect(keys(s.split("outputs:")[1]!.split("runs:")[0]!)).toEqual([
    "build-code",
    "build-status",
    "build-percentage",
    "poll-count",
    "duration-ms",
    "result-json",
    "notification-event",
  ]);
  expect(s).toContain("using: node24");
});

it("limits GitHub Packages credentials to installation steps", () => {
  for (const file of ["ci.yml", "sandbox-smoke.yml"]) {
    const s = read(".github/workflows/" + file);
    expect(s).toContain("packages: read");
    expect(s).not.toContain("packages: write");
    const installations = [
      ...s.matchAll(
        /- run: pnpm install --frozen-lockfile\n {8}env:\n {10}NODE_AUTH_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}/g,
      ),
    ];
    expect(installations).toHaveLength(file === "ci.yml" ? 2 : 1);
    expect([...s.matchAll(/secrets\./g)]).toHaveLength(installations.length);
    expect([
      ...s.matchAll(/registry-url: https:\/\/npm.pkg.github.com/g),
    ]).toHaveLength(installations.length);
    expect([...s.matchAll(/scope: "@commercekit-tools"/g)]).toHaveLength(
      installations.length,
    );
  }
});
