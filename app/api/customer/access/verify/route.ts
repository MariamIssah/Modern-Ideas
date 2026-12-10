import { apiError, isSameOriginRequest } from "../../../../lib/admin-api";
import {
  createCustomerSession,
  setCustomerCookie,
} from "../../../../lib/customer-auth";
import { hashCustomerAccessToken } from "../../../../lib/order-notifications";
import { supabaseRequest } from "../../../../lib/supabase";

type CustomerAccessToken = {
  id: string;
  customer_id: string;
};

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Sign-in must come from this website." }, { status: 403 });
  }

  try {
    const body: unknown = await request.json();
    const token = typeof body === "object" && body !== null && "token" in body && typeof body.token === "string"
      ? body.token
      : "";
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
      return Response.json({ error: "This sign-in link is invalid or has expired." }, { status: 400 });
    }

    const tokenHash = hashCustomerAccessToken(token);
    const now = new Date().toISOString();
    const matches = await supabaseRequest<CustomerAccessToken[]>(
      `/rest/v1/customer_access_tokens?token_hash=eq.${tokenHash}&used_at=is.null&expires_at=gt.${encodeURIComponent(now)}&select=id,customer_id&limit=1`,
    );
    if (!matches.length) {
      return Response.json({ error: "This sign-in link is invalid, expired, or already used." }, { status: 400 });
    }

    const used = await supabaseRequest<CustomerAccessToken[]>(
      `/rest/v1/customer_access_tokens?id=eq.${encodeURIComponent(matches[0].id)}&used_at=is.null&expires_at=gt.${encodeURIComponent(now)}&select=id,customer_id`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ used_at: now }),
      },
    );
    if (!used.length) {
      return Response.json({ error: "This sign-in link has already been used." }, { status: 400 });
    }

    const response = Response.json({ authenticated: true });
    setCustomerCookie(response, createCustomerSession(used[0].customer_id));
    return response;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The sign-in request is not valid JSON." }, { status: 400 });
    }
    return apiError(error);
  }
}
