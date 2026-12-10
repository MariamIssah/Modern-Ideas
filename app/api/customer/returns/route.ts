import { getAuthenticatedCustomerId } from "../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../lib/admin-api";
import { OrderValidationError } from "../../../lib/order-service";
import { supabaseRequest } from "../../../lib/supabase";

type CreatedReturnItem = {
  id: string;
  return_id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type CreatedReturn = {
  id: string;
  order_id: string;
  reason: string;
  status: "requested";
  credit_amount: number;
  created_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Return requests must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to request a return." }, { status: 401 });

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Return details are required." }, { status: 400 });
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!orderId || !reason || reason.length > 2000 || !Array.isArray(body.items)) {
      return Response.json({ error: "Order, return reason, and book quantities are required." }, { status: 400 });
    }

    const items = body.items.map((item) => {
      if (!isRecord(item) || typeof item.orderItemId !== "string" || typeof item.quantity !== "number") {
        throw new OrderValidationError("Each return line must include a book and quantity.");
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
        throw new OrderValidationError("Return quantities must be positive whole numbers.");
      }
      return { orderItemId: item.orderItemId, quantity: item.quantity };
    });
    if (!items.length || items.length > 25) {
      return Response.json({ error: "Select between 1 and 25 book lines to return." }, { status: 400 });
    }

    const returnId = await supabaseRequest<string>("/rest/v1/rpc/create_customer_return", {
      method: "POST",
      body: JSON.stringify({
        p_order_id: orderId,
        p_customer_id: customerId,
        p_reason: reason,
        p_items: items,
      }),
    });
    if (!returnId) throw new Error("The return request was not saved.");

    const [returns, returnItems] = await Promise.all([
      supabaseRequest<CreatedReturn[]>(
        `/rest/v1/admin_order_returns?id=eq.${encodeURIComponent(returnId)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,order_id,reason,status,credit_amount,created_at&limit=1`,
      ),
      supabaseRequest<CreatedReturnItem[]>(
        `/rest/v1/admin_order_return_items?return_id=eq.${encodeURIComponent(returnId)}&select=id,return_id,book_title,quantity,unit_price,line_total`,
      ),
    ]);
    if (!returns.length) throw new Error("The return request was saved but could not be loaded.");
    return Response.json({ return: { ...returns[0], items: returnItems } }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The return request is not valid JSON." }, { status: 400 });
    }
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return apiError(error);
  }
}
