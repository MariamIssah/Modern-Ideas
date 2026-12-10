import { getAuthenticatedCustomerId } from "../../../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../../../lib/admin-api";
import { supabaseRequest } from "../../../../../lib/supabase";

export async function POST(request: Request, context: RouteContext<"/api/customer/orders/[id]/receipt">) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Receipt confirmation must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to confirm receipt." }, { status: 401 });

  try {
    const { id } = await context.params;
    await supabaseRequest<string>("/rest/v1/rpc/confirm_customer_order_receipt", {
      method: "POST",
      body: JSON.stringify({ p_order_id: id, p_customer_id: customerId, p_token_hash: null }),
    });
    return Response.json({ confirmed: true, confirmedAt: new Date().toISOString() });
  } catch (error) {
    return apiError(error);
  }
}
