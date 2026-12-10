import { apiError, isSameOriginRequest } from "../../../../lib/admin-api";
import {
  createCustomerSession,
  setCustomerCookie,
} from "../../../../lib/customer-auth";
import {
  getSupabaseAuthConfiguration,
  supabaseRequest,
} from "../../../../lib/supabase";

type SupabaseUser = {
  email?: string;
  email_confirmed_at?: string | null;
};

type SupabaseVerification = {
  user?: SupabaseUser;
};

type Customer = {
  id: string;
};

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Sign-in must come from this website." }, { status: 403 });
  }

  try {
    const body: unknown = await request.json();
    const accessToken =
      typeof body === "object" && body !== null && "accessToken" in body && typeof body.accessToken === "string"
        ? body.accessToken
        : "";
    const requestedEmail =
      typeof body === "object" && body !== null && "email" in body && typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : "";
    const token =
      typeof body === "object" && body !== null && "token" in body && typeof body.token === "string"
        ? body.token.trim()
        : "";
    const hasAccessToken = accessToken.length > 0;
    const hasEmailCode = requestedEmail.length > 0 || token.length > 0;
    if (hasAccessToken === hasEmailCode) {
      return Response.json({ error: "Provide a sign-in link or an email verification code." }, { status: 400 });
    }

    const { url, anonKey } = getSupabaseAuthConfiguration();
    let user: SupabaseUser | null;
    if (hasEmailCode) {
      if (
        requestedEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedEmail) ||
        !/^[A-Za-z0-9]{4,12}$/.test(token)
      ) {
        return Response.json({ error: "Enter the email address and verification code from your email." }, { status: 400 });
      }

      const verificationResponse = await fetch(`${url}/auth/v1/verify`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: requestedEmail, token, type: "email" }),
        cache: "no-store",
      });
      if (!verificationResponse.ok) {
        return Response.json({ error: "The verification code is invalid or has expired." }, { status: 401 });
      }
      const verification = (await verificationResponse.json()) as SupabaseVerification;
      user = verification.user ?? null;
    } else {
      if (accessToken.length < 20 || accessToken.length > 8192) {
        return Response.json({ error: "This sign-in link is invalid or has expired." }, { status: 401 });
      }

      const authResponse = await fetch(`${url}/auth/v1/user`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
      });
      if (!authResponse.ok) {
        return Response.json({ error: "This sign-in link is invalid or has expired." }, { status: 401 });
      }
      user = (await authResponse.json()) as SupabaseUser;
    }

    const verifiedEmail = user?.email?.trim().toLowerCase();
    if (!verifiedEmail || !user?.email_confirmed_at) {
      return Response.json({ error: "This email address has not been verified." }, { status: 403 });
    }

    const customers = await supabaseRequest<Customer[]>(
      `/rest/v1/customers?email=eq.${encodeURIComponent(verifiedEmail)}&select=id&limit=1`,
    );
    if (!customers.length) {
      return Response.json({ error: "No customer orders were found for this email." }, { status: 403 });
    }

    const response = Response.json({ authenticated: true });
    setCustomerCookie(response, createCustomerSession(customers[0].id));
    return response;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The sign-in request is not valid JSON." }, { status: 400 });
    }
    return apiError(error);
  }
}
