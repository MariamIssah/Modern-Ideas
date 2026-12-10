import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "modern_ideas_admin";
const SESSION_LIFETIME_SECONDS = 60 * 60 * 8;

export function isAdminConfigured() {
  return Boolean(
    process.env.ADMIN_PASSWORD &&
    process.env.ADMIN_PASSWORD.length >= 16 &&
    process.env.ADMIN_SESSION_SECRET &&
    process.env.ADMIN_SESSION_SECRET.length >= 32,
  );
}

function getSessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Admin authentication is not configured. Set ADMIN_SESSION_SECRET to at least 32 characters.");
  }
  return secret;
}

function sign(value: string) {
  return createHmac("sha256", getSessionSecret()).update(value).digest("base64url");
}

export function verifyAdminPassword(password: string) {
  const configuredPassword = process.env.ADMIN_PASSWORD;
  if (!configuredPassword) return false;

  const suppliedDigest = createHmac("sha256", "modern-ideas-admin-password")
    .update(password)
    .digest();
  const configuredDigest = createHmac("sha256", "modern-ideas-admin-password")
    .update(configuredPassword)
    .digest();
  return timingSafeEqual(suppliedDigest, configuredDigest);
}

export function createAdminSession() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS;
  const payload = String(expiresAt);
  return `${payload}.${sign(payload)}`;
}

export function setAdminCookie(response: Response, token: string) {
  response.headers.append(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${SESSION_LIFETIME_SECONDS}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}

export function clearAdminCookie(response: Response) {
  response.headers.append(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}

export async function isAdminAuthenticated() {
  const token = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  if (!token || !isAdminConfigured()) return false;

  const [expiresAt, signature, ...extra] = token.split(".");
  if (!expiresAt || !signature || extra.length > 0) return false;
  if (!/^\d+$/.test(expiresAt) || Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false;

  const expected = Buffer.from(sign(expiresAt));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
