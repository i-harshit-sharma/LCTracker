import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
} from "vitest";
import { EventEmitter } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";

// Never run the real start.sh or pm2
const spawn = vi.hoisted(() => vi.fn());
vi.mock("child_process", () => ({ spawn, exec: vi.fn() }));
vi.mock("@workspace/db", () => ({}));
vi.mock("../lib/auth", () => ({
  requireAuth: vi.fn(),
  requireAdminPassword: vi.fn(),
}));
vi.mock("../lib/leetcode", () => ({}));
vi.mock("../lib/poller", () => ({}));
vi.mock("../lib/posthog", () => ({ default: { capture: vi.fn() } }));

import adminRouter from "./admin";

let server: Server;
let script: any;

beforeAll(async () => {
  const app = express().use(adminRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  vi.stubEnv("DEPLOY_SECRET", "secret");
  spawn.mockReset().mockImplementation((command: string) => {
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    if (command === "bash") script = child;
    return child;
  });
});

const deploy = (secret = "secret") =>
  fetch(
    `http://127.0.0.1:${(server.address() as AddressInfo).port}/admin/deploy`,
    { method: "POST", headers: { "x-deploy-secret": secret } },
  );
const scriptStarted = () =>
  vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
const pm2Calls = () => spawn.mock.calls.filter(([cmd]) => cmd === "pm2");

describe("POST /admin/deploy", () => {
  it("should report success before restarting itself", async () => {
    const pending = deploy();
    await scriptStarted();
    expect(spawn.mock.calls[0][1]).toEqual([
      expect.stringMatching(/start\.sh$/),
      "--no-restart",
    ]);

    script.stdout.emit("data", "building...");
    script.emit("close", 0);

    const body = await (await pending).text();
    expect(body).toContain("building...");
    expect(body).toContain("✅ Build deployed");
    expect(pm2Calls()).toEqual([]);

    await vi.waitFor(() => expect(pm2Calls()).toHaveLength(1), 3_000);
    expect(pm2Calls()[0][1]).toEqual(["restart", "leetcode-api"]);
  });

  it("should not restart after a failed build", async () => {
    const pending = deploy();
    await scriptStarted();
    script.emit("close", 1);

    // CI matches this text at the start of a line
    expect(await (await pending).text()).toMatch(
      /^❌ Deployment failed with code 1$/m,
    );
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(pm2Calls()).toEqual([]);
  });

  it("should refuse a second deploy while one is running", async () => {
    const first = deploy();
    await scriptStarted();
    expect((await deploy()).status).toBe(409);

    script.emit("close", 1);
    await (await first).text();
  });

  it("should reject a wrong secret", async () => {
    expect((await deploy("wrong")).status).toBe(401);
    expect(spawn).not.toHaveBeenCalled();
  });
});
