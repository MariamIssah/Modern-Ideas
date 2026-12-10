import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const CUSTOMER_COOKIE_NAME = "modern_ideas_customer";
export const CUSTOMER_ACCESS_COOKIE_NAME = "modern_ideas_customer_access";
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 7;
const ACCESS_LIFETIME_SECONDS = 60 * 60 * 24;

function getSessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Customer sign-in is not configured. Set ADMIN_SESSION_SECRET to at least 32 characters.");
  }
  return secret;
}

function sign(payload: string, purpose: "session" | "access" = "session") {
  return createHmac("sha256", getSessionSecret())
    .update(`customer-${purpose}:${payload}`)
    .digest("base64url");
}

export function createCustomerSession(customerId: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS;
  const payload = `${customerId}.${expiresAt}`;
  return `${payload}.${sign(payload)}`;
}

function createCustomerAccessGrant(customerId: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + ACCESS_LIFETIME_SECONDS;
  const payload = `${customerId}.${expiresAt}`;
  return `${payload}.${sign(payload, "access")}`;
}

function appendCookie(response: Response, name: string, token: string, maxAge: number) {
  response.headers.append(
    "Set-Cookie",
    `${name}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}

export function setCustomerCookie(response: Response, token: string) {
  const separator = token.indexOf(".");
  if (separator <= 0) throw new Error("Cannot set a customer cookie from an invalid session.");
  const customerId = token.slice(0, separator);
  appendCookie(response, CUSTOMER_COOKIE_NAME, token, SESSION_LIFETIME_SECONDS);
  appendCookie(response, CUSTOMER_ACCESS_COOKIE_NAME, createCustomerAccessGrant(customerId), ACCESS_LIFETIME_SECONDS);
}

export function clearCustomerCookie(response: Response) {
  appendCookie(response, CUSTOMER_COOKIE_NAME, "", 0);
  clearCustomerAccessCookie(response);
}

export function clearCustomerAccessCookie(response: Response) {
  appendCookie(response, CUSTOMER_ACCESS_COOKIE_NAME, "", 0);
}

export function setCustomerAccessCookie(response: Response, customerId: string) {
  appendCookie(response, CUSTOMER_ACCESS_COOKIE_NAME, createCustomerAccessGrant(customerId), ACCESS_LIFETIME_SECONDS);
}

function getCustomerIdFromToken(token: string | undefined, purpose: "session" | "access") {
  if (!token) return null;
  const [customerId, expiresAt, signature, ...extra] = token.split(".");
  if (
    extra.length ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(customerId ?? "") ||
    !/^\d+$/.test(expiresAt ?? "") ||
    Number(expiresAt) <= Math.floor(Date.now() / 1000) ||
    !signature
  ) {
    return null;
  }

  const payload = `${customerId}.${expiresAt}`;
  const expected = Buffer.from(sign(payload, purpose));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? customerId : null;
}

export async function getCustomerSessionId() {
  const cookieStore = await cookies();
  return getCustomerIdFromToken(cookieStore.get(CUSTOMER_COOKIE_NAME)?.value, "session");
}

export async function getAuthenticatedCustomerId() {
  const cookieStore = await cookies();
  const customerId = getCustomerIdFromToken(cookieStore.get(CUSTOMER_COOKIE_NAME)?.value, "session");
  const accessCustomerId = getCustomerIdFromToken(cookieStore.get(CUSTOMER_ACCESS_COOKIE_NAME)?.value, "access");
  return customerId && customerId === accessCustomerId ? customerId : null;
}

export function hashCustomerEmailForRateLimit(email: string) {
  return createHmac("sha256", getSessionSecret())
    .update(`customer-access-email:${email}`)
    .digest("hex");
}
