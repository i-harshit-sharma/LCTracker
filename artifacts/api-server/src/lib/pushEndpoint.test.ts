import { describe, it, expect } from "vitest";
import { isPushServiceEndpoint } from "./pushEndpoint";

describe("isPushServiceEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91b-x_y",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAAA",
    "https://web.push.apple.com/QGk",
    "https://wns2-par02p.notify.windows.com/w/?token=BQ%2b%2f",
  ])("should accept %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "",
    "not a url",
    "http://fcm.googleapis.com/x",
    "https://localhost/x",
    "https://169.254.169.254/latest/meta-data/",
    "https://evil.example/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pass@fcm.googleapis.com/x",
    "https://fcm.googleapis.com@evil.example/x",
    "https://evil.example\\@fcm.googleapis.com/x",
    "https://evil.example#@fcm.googleapis.com/x",
    " https://fcm.googleapis.com/x",
  ])("should reject %j", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(false);
  });
});
