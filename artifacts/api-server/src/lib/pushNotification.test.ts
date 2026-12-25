import { describe, it, expect, vi } from "vitest";

const sendNotification = vi.hoisted(() => {
  // pushNotification.ts refuses to load without these
  process.env.VAPID_PUBLIC_KEY = "public";
  process.env.VAPID_PRIVATE_KEY = "private";
  return vi.fn();
});
vi.mock("web-push", () => ({
  default: { setVapidDetails: vi.fn(), sendNotification },
}));
vi.mock("@workspace/db", () => ({}));
vi.mock("./posthog", () => ({ default: { capture: vi.fn() } }));

import { sendPushNotification } from "./pushNotification";

const send = (endpoint: string) =>
  sendPushNotification(
    { endpoint, p256dh: "key", auth: "auth" },
    { title: "t", body: "b" },
  );

describe("sendPushNotification", () => {
  it("should not contact a stored endpoint outside the push services", async () => {
    await send("https://169.254.169.254/latest/meta-data/");
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("should send to a real push service", async () => {
    await send("https://fcm.googleapis.com/fcm/send/abc");
    expect(sendNotification).toHaveBeenCalledOnce();
  });
});
