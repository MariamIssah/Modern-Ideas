import { apiError, isSameOriginRequest } from "../../../lib/admin-api";
import { hashReceiptConfirmationToken } from "../../../lib/order-notifications";
import { supabaseRequest } from "../../../lib/supabase";

type ConfirmationOrder = { id: string };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Confirmation must come from the confirmation page." }, { status: 403 });
  }

  try {
    const body: unknown = await request.json();
    const token =
      typeof body === "object" && body !== null && "token" in body && typeof body.token === "string"
        ? body.token
        : "";
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
      return Response.json({ error: "This confirmation link is invalid or has expired." }, { status: 400 });
    }

    const tokenHash = hashReceiptConfirmationToken(token);
    const matches = await supabaseRequest<ConfirmationOrder[]>(
      `/rest/v1/admin_orders?receipt_confirmation_token_hash=eq.${tokenHash}&supply_status=eq.supplied&select=id&limit=1`,
    );
    if (!matches.length) {
      return Response.json({ error: "This confirmation link is invalid or has already been used." }, { status: 404 });
    }

    await supabaseRequest<string>("/rest/v1/rpc/confirm_customer_order_receipt", {
      method: "POST",
      body: JSON.stringify({
        p_order_id: matches[0].id,
        p_customer_id: null,
        p_token_hash: tokenHash,
      }),
    });
    return Response.json({ confirmed: true });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The confirmation request is not valid JSON." }, { status: 400 });
    }
    return apiError(error);
  }
}
