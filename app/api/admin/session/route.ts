import {
  clearAdminCookie,
  createAdminSession,
  isAdminAuthenticated,
  isAdminConfigured,
  setAdminCookie,
  verifyAdminPassword,
} from "../../../lib/admin-auth";
import { isSameOriginRequest } from "../../../lib/admin-api";
import { isSupabaseConfigured } from "../../../lib/supabase";

export async function GET() {
  return Response.json({
    authenticated: await isAdminAuthenticated(),
    configured: isAdminConfigured() && isSupabaseConfigured(),
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Sign-in request must come from this website." }, { status: 403 });
  }

  if (!isAdminConfigured() || !isSupabaseConfigured()) {
    return Response.json(
      { error: "Admin setup is incomplete. Configure Supabase and the admin environment variables." },
      { status: 503 },
    );
  }

  try {
    const body: unknown = await request.json();
    const password =
      typeof body === "object" && body !== null && "password" in body && typeof body.password === "string"
        ? body.password
        : "";

    if (!verifyAdminPassword(password)) {
      return Response.json({ error: "The password is incorrect." }, { status: 401 });
    }

    const response = Response.json({ authenticated: true });
    setAdminCookie(response, createAdminSession());
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sign-in failed.";
    return Response.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Sign-out request must come from this website." }, { status: 403 });
  }

  const response = Response.json({ authenticated: false });
  clearAdminCookie(response);
  return response;
}
