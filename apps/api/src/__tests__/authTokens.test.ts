import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { User } from "../models/User.js";
import { signAccessToken, signSetPasswordToken } from "../services/authService.js";

const app = createApp();

describe("access_token cookie", () => {
  it("accepts a login token but not a set-password token signed with the same secret", async () => {
    const user = await User.create({ name: "T", email: `t${Date.now()}@example.com`, password_hash: "x", role: "customer" });
    const asCookie = (token: string) => request(app).get("/api/licenses/me").set("Cookie", `access_token=${token}`);

    expect((await asCookie(signAccessToken({ sub: user._id.toString(), role: "customer" }))).status).toBe(200);
    expect((await asCookie(signSetPasswordToken(user._id.toString()))).status).toBe(401);
  });
});

// Every public page asks who's logged in. A visitor with no auth cookies is just
// logged out — answer 200 null, not a 401 that logs a console error and fires a refresh.
describe("GET /api/auth/session", () => {
  it("is 200 null for a visitor with no auth cookies", async () => {
    const res = await request(app).get("/api/auth/session");
    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
  });

  it("returns the user, without the password hash, for a valid access cookie", async () => {
    const user = await User.create({ name: "S", email: `s${Date.now()}@example.com`, password_hash: "x", role: "customer" });
    const res = await request(app).get("/api/auth/session").set("Cookie", `access_token=${signAccessToken({ sub: user._id.toString(), role: "customer" })}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(user.email);
    expect(res.body.password_hash).toBeUndefined();
  });

  it("is 401 when only the refresh cookie is left, so the client renews the session", async () => {
    expect((await request(app).get("/api/auth/session").set("Cookie", "refresh_token=anything")).status).toBe(401);
  });

  it("is 401 for an invalid or wrong-kind access token", async () => {
    const user = await User.create({ name: "W", email: `w${Date.now()}@example.com`, password_hash: "x", role: "customer" });
    expect((await request(app).get("/api/auth/session").set("Cookie", "access_token=garbage")).status).toBe(401);
    expect((await request(app).get("/api/auth/session").set("Cookie", `access_token=${signSetPasswordToken(user._id.toString())}`)).status).toBe(401);
  });

  it("is 401 when the token's user no longer exists", async () => {
    const res = await request(app).get("/api/auth/session").set("Cookie", `access_token=${signAccessToken({ sub: "6b0000000000000000000000", role: "customer" })}`);
    expect(res.status).toBe(401);
  });
});
