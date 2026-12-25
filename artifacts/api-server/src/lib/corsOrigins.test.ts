import { describe, it, expect, vi, afterEach } from "vitest";
import { getAllowedOrigins } from "./corsOrigins";

describe("getAllowedOrigins", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("should allow nothing by default in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CORS_ORIGINS", undefined);
    expect(getAllowedOrigins()).toEqual([]);
  });

  it("should allow only configured origins in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CORS_ORIGINS", "https://a.example/, https://b.example,");
    expect(getAllowedOrigins()).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });

  it("should allow the Vite dev server outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CORS_ORIGINS", undefined);
    expect(getAllowedOrigins()).toContain("http://localhost:5173");
  });
});
