import { getAuthenticatedCustomerId } from "../../../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../../../lib/admin-api";
import { supabaseRequest } from "../../../../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request, context: RouteContext<"/api/customer/orders/[id]/delivery-issue">) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Delivery issues must be sent from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to report a delivery issue." }, { status: 401 });

  try {
    const body: unknown = await request.json();
    const message = isRecord(body) && typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 2000) {
      return Response.json({ error: "Describe the delivery issue in 1 to 2,000 characters." }, { status: 400 });
    }

    const { id } = await context.params;
    await supabaseRequest<string>("/rest/v1/rpc/report_customer_delivery_issue", {
      method: "POST",
      body: JSON.stringify({ p_order_id: id, p_customer_id: customerId, p_message: message }),
    });
    return Response.json({ reported: true });
  } catch (error) {
    return apiError(error);
  }
}
