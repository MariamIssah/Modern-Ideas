import { apiError, isSameOriginRequest } from "../../../../lib/admin-api";
import {
  createCustomerAccessToken,
  isEmailConfigured,
  sendCustomerAccessEmail,
} from "../../../../lib/order-notifications";
import {
  clearCustomerAccessCookie,
  getCustomerSessionId,
  hashCustomerEmailForRateLimit,
  setCustomerAccessCookie,
} from "../../../../lib/customer-auth";
import {
  isSupabaseConfigured,
  supabaseRequest,
} from "../../../../lib/supabase";

type Customer = {
  id: string;
  email: string;
  name: string;
};

type CustomerAccessRequestClaim = {
  allowed: boolean;
  retry_at: string | null;
};

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Sign-in requests must come from this website." }, { status: 403 });
  }
  if (!isSupabaseConfigured()) {
    return Response.json({ error: "Customer sign-in is not configured. Please contact our team." }, { status: 503 });
  }

  try {
    const body: unknown = await request.json();
    const email = typeof body === "object" && body !== null && "email" in body && typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    const signedInCustomerId = await getCustomerSessionId();
    if (signedInCustomerId) {
      const signedInCustomers = await supabaseRequest<Customer[]>(
        `/rest/v1/customers?id=eq.${encodeURIComponent(signedInCustomerId)}&select=id,email,name&limit=1`,
      );
      if (signedInCustomers[0]?.email.trim().toLowerCase() === email) {
        const response = Response.json({ authenticated: true });
        setCustomerAccessCookie(response, signedInCustomerId);
        return response;
      }
    }

    if (!isEmailConfigured() || !process.env.APP_BASE_URL) {
      const response = Response.json({ error: "Customer sign-in email is not configured. Please contact our team." }, { status: 503 });
      clearCustomerAccessCookie(response);
      return response;
    }

    const requestClaims = await supabaseRequest<CustomerAccessRequestClaim[]>(
      "/rest/v1/rpc/claim_customer_access_request",
      {
        method: "POST",
        body: JSON.stringify({ p_email_hash: hashCustomerEmailForRateLimit(email) }),
      },
    );
    const requestClaim = requestClaims[0];
    if (!requestClaim) {
      throw new Error("Could not verify the customer sign-in request limit.");
    }
    if (!requestClaim.allowed) {
      if (!requestClaim.retry_at) {
        throw new Error("The customer sign-in request limit did not include a retry time.");
      }
      const response = Response.json(
        {
          error: "A sign-in link was requested recently. You can request another one after the time shown.",
          retryAt: requestClaim.retry_at,
        },
        { status: 429 },
      );
      clearCustomerAccessCookie(response);
      return response;
    }

    const customers = await supabaseRequest<Customer[]>(
      `/rest/v1/customers?email=eq.${encodeURIComponent(email)}&select=id,email,name&limit=1`,
    );
    if (!customers.length) {
      const response = Response.json({ message: "If that email has orders, a sign-in link will arrive shortly." });
      clearCustomerAccessCookie(response);
      return response;
    }

    const { token, tokenHash } = createCustomerAccessToken();
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const createdTokens = await supabaseRequest<Array<{ id: string }>>(
      "/rest/v1/customer_access_tokens",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          customer_id: customers[0].id,
          token_hash: tokenHash,
          expires_at: expiresAt,
        }),
      },
    );
    if (!createdTokens.length) {
      throw new Error("Could not create a customer sign-in link.");
    }

    try {
      await sendCustomerAccessEmail({
        email: customers[0].email,
        customerName: customers[0].name,
        baseUrl: process.env.APP_BASE_URL,
        token,
      });
    } catch (emailError) {
      try {
        await supabaseRequest<void>(
          `/rest/v1/customer_access_tokens?token_hash=eq.${encodeURIComponent(tokenHash)}&used_at=is.null`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ used_at: new Date().toISOString() }),
          },
        );
      } catch (revokeError) {
        console.error("Could not revoke an unsent customer access link:", revokeError);
      }
      console.error("Could not send customer access link email:", emailError);
      const response = Response.json(
        { error: "We could not send the sign-in link. Please try again later or contact our team." },
        { status: 503 },
      );
      clearCustomerAccessCookie(response);
      return response;
    }

    const response = Response.json({ message: "If that email has orders, a sign-in link will arrive shortly." });
    clearCustomerAccessCookie(response);
    return response;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The sign-in request is not valid JSON." }, { status: 400 });
    }
    const response = apiError(error);
    clearCustomerAccessCookie(response);
    return response;
  }
}
