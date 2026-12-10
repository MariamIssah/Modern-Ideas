import { isAdminAuthenticated } from "./admin-auth";

export async function requireAdmin() {
  if (await isAdminAuthenticated()) return null;
  return Response.json({ error: "Admin sign-in is required." }, { status: 401 });
}

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function apiError(error: unknown) {
  console.error("API request failed:", error);
  return Response.json(
    { error: "The request could not be completed. Please try again or contact support if it continues." },
    { status: 500 },
  );
}
