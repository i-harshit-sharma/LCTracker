import { describe, it, expect } from "vitest";
import {
  CreateFollowBody,
  GetLeetcodeProfileParams,
  ListActivityQueryParams,
} from "@workspace/api-zod";

describe("username input", () => {
  it("should be stored and looked up in lowercase", () => {
    expect(CreateFollowBody.parse({ leetcodeUsername: " Alice " })).toEqual({
      leetcodeUsername: "alice",
    });
    expect(GetLeetcodeProfileParams.parse({ username: "Alice" })).toEqual({
      username: "alice",
    });
    expect(ListActivityQueryParams.parse({ myUsername: "Alice" })).toEqual(
      expect.objectContaining({ myUsername: "alice" }),
    );
  });

  it("should reject a blank username", () => {
    expect(CreateFollowBody.safeParse({ leetcodeUsername: "  " }).success).toBe(
      false,
    );
  });

  it("should leave an absent activity username absent", () => {
    expect(ListActivityQueryParams.parse({}).myUsername).toBeUndefined();
  });
});
