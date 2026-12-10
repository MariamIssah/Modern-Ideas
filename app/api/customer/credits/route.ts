import { getAuthenticatedCustomerId } from "../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Credit requests must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to request pay-later credit." }, { status: 401 });

  try {
    const body: unknown = await request.json();
    const orderId = isRecord(body) && typeof body.orderId === "string" ? body.orderId : "";
    const notes = isRecord(body) && typeof body.notes === "string" ? body.notes.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
      return Response.json({ error: "Choose a valid order for the credit request." }, { status: 400 });
    }
    if (notes.length > 500) return Response.json({ error: "Credit request notes must be 500 characters or fewer." }, { status: 400 });

    const requestId = await supabaseRequest<string>("/rest/v1/rpc/request_customer_order_credit", {
      method: "POST",
      body: JSON.stringify({ p_order_id: orderId, p_customer_id: customerId, p_notes: notes }),
    });
    return Response.json({ creditRequestId: requestId }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
