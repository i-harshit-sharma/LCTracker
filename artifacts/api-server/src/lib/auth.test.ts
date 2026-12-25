import { describe, it, expect, vi, afterEach } from "vitest";
import { requireAdminPassword } from "./auth";

function call(password?: string) {
  const req = { headers: password ? { "x-admin-password": password } : {} };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  requireAdminPassword(req as any, res as any, next);
  return { res, next };
}

describe("requireAdminPassword", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, ""])(
    "should reject every request when ADMIN_PASSWORD is %j",
    (configured) => {
      vi.stubEnv("ADMIN_PASSWORD", configured);
      const { res, next } = call();
      expect(res.status).toHaveBeenCalledWith(503);
      expect(next).not.toHaveBeenCalled();
    },
  );

  it("should reject a missing or wrong password", () => {
    vi.stubEnv("ADMIN_PASSWORD", "secret");
    for (const { res, next } of [call(), call("wrong")]) {
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it("should accept the right password", () => {
    vi.stubEnv("ADMIN_PASSWORD", "secret");
    expect(call("secret").next).toHaveBeenCalledOnce();
  });
});
