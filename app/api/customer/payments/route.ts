import { getAuthenticatedCustomerId } from "../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../lib/admin-api";
import { calculateOrderPaymentSummary } from "../../../lib/order-pricing";
import { supabaseRequest } from "../../../lib/supabase";

type CustomerOrderBalance = {
  id: string;
  customer_id: string;
  total_amount: number;
  amount_paid: number;
  pricing_status: "pending" | "confirmed";
  supply_status: "yet_to_supply" | "supplied" | "cancelled";
  fulfillment_status: "new" | "confirmed" | "preparing" | "supplied" | "received" | "cancelled";
  delivery_issue_status: "none" | "open" | "resolved";
  customer_confirmed_at: string | null;
};

type ExistingPayment = {
  amount: number;
  status: "pending" | "confirmed" | "rejected";
};

type SavedPayment = {
  id: string;
  order_id: string;
  amount: number;
  payment_method: "momo" | "bank" | "cash";
  reference: string;
  status: "pending";
  created_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Payment updates must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to submit a payment." }, { status: 401 });

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Payment details are required." }, { status: 400 });
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const amount = typeof body.amount === "number" && Number.isFinite(body.amount) ? Math.round(body.amount * 100) / 100 : 0;
    const method = body.method === "momo" || body.method === "bank" || body.method === "cash"
      ? body.method
      : null;
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (!orderId || amount <= 0 || !method) {
      return Response.json({ error: "Choose an order, a valid payment amount, and a payment method." }, { status: 400 });
    }
    if (reference.length > 120 || notes.length > 500) {
      return Response.json({ error: "Reference or payment notes exceed the allowed length." }, { status: 400 });
    }

    const orders = await supabaseRequest<CustomerOrderBalance[]>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(orderId)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,customer_id,total_amount,amount_paid,pricing_status,supply_status,fulfillment_status,delivery_issue_status,customer_confirmed_at&limit=1`,
    );
    if (!orders.length) return Response.json({ error: "Order was not found." }, { status: 404 });
    const order = orders[0];
    if (order.supply_status === "cancelled") {
      return Response.json({ error: "Payments cannot be submitted for a cancelled order." }, { status: 409 });
    }
    if (order.supply_status !== "supplied" || !order.customer_confirmed_at || order.delivery_issue_status === "open") {
      return Response.json({ error: "Payment is available only after you confirm receipt of the supplied order." }, { status: 409 });
    }
    if (order.pricing_status !== "confirmed") {
      return Response.json({ error: "Payment is available after our team confirms the order price." }, { status: 409 });
    }

    const payments = await supabaseRequest<ExistingPayment[]>(
      `/rest/v1/admin_order_payments?order_id=eq.${encodeURIComponent(orderId)}&select=amount,status`,
    );
    const awaitingReview = payments
      .filter((payment) => payment.status === "pending")
      .map((payment) => Number(payment.amount));
    const balance = calculateOrderPaymentSummary(
      Number(order.total_amount),
      Number(order.amount_paid),
      awaitingReview,
    ).balance;
    if (amount > balance + 0.001) {
      return Response.json({ error: `Payment amount exceeds the remaining balance of GHS ${balance.toFixed(2)}.` }, { status: 400 });
    }

    const result = await supabaseRequest<SavedPayment[]>("/rest/v1/admin_order_payments?select=id,order_id,amount,payment_method,reference,status,created_at", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        order_id: orderId,
        customer_id: customerId,
        amount,
        payment_method: method,
        reference,
        notes,
        status: "pending",
        submitted_by: "customer",
      }),
    });
    if (!result.length) throw new Error("The payment submission was not saved.");
    return Response.json({ payment: result[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The payment request is not valid JSON." }, { status: 400 });
    }
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("fulfillment_status") || detail.includes("delivery_issue_status")) {
      return Response.json({
        error: "Customer payments are disabled until the delivery-confirmation migration is applied.",
      }, { status: 503 });
    }
    return apiError(error);
  }
}
