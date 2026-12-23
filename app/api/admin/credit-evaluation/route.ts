import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numeric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export async function GET(request: Request) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const url = new URL(request.url);
    const orderId = url.searchParams.get("orderId") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
      return Response.json({ error: "Choose a valid order." }, { status: 400 });
    }
    const orders = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(orderId)}&select=id,customer_id,customer_name,total_amount,created_at&limit=1`,
    );
    const order = orders[0];
    if (!order) return Response.json({ error: "Order was not found." }, { status: 404 });
    const customerId = typeof order.customer_id === "string" ? order.customer_id : "";
    if (!customerId) {
      return Response.json({
        order,
        customerIdentified: false,
        previousOutstanding: 0,
        newOrderAmount: numeric(order.total_amount),
        potentialExposure: numeric(order.total_amount),
        debts: [],
        paymentHistory: [],
        orders: [],
        aiSummary: "Customer identification is uncertain. Manual identity verification is required before a credit decision.",
        recommendedDecision: "held",
      });
    }

    const [customerRows, debts, paymentHistory, historicalOrders] = await Promise.all([
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/customers?id=eq.${encodeURIComponent(customerId)}&select=id,name,email,phone,customer_type&limit=1`,
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/customer_debts?customer_id=eq.${encodeURIComponent(customerId)}&select=id,origin_year,invoice_number,source,original_amount,remaining_balance,status,created_at&order=origin_year.asc`,
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/customer_repayments?customer_id=eq.${encodeURIComponent(customerId)}&select=id,amount,payment_method,reference,received_at&order=received_at.desc`,
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/admin_orders?customer_id=eq.${encodeURIComponent(customerId)}&select=id,total_amount,amount_paid,fulfillment_status,supply_status,created_at&order=created_at.desc&limit=100`,
      ),
    ]);
    const previousOutstanding = debts
      .filter((debt) => debt.status === "unpaid" || debt.status === "part_paid")
      .reduce((sum, debt) => sum + numeric(debt.remaining_balance), 0);
    const newOrderAmount = numeric(order.total_amount);
    const potentialExposure = previousOutstanding + newOrderAmount;
    let recommendedDecision = "approved";
    if (previousOutstanding > 0) recommendedDecision = "held";
    if (previousOutstanding >= 5000) recommendedDecision = "held";

    const paidCount = paymentHistory.length;
    const paidAmount = paymentHistory.reduce((sum, payment) => sum + numeric(payment.amount), 0);
    const aiSummary = previousOutstanding > 0
      ? `${String(customerRows[0]?.name ?? order.customer_name ?? "This customer")} has an outstanding balance of GH\u20B5${previousOutstanding.toFixed(2)} originating from previous purchases. ${paidCount ? `${paidCount} repayment record(s) totaling GH\u20B5${paidAmount.toFixed(2)} are on file.` : "No repayment records are on file."} The new order is GH\u20B5${newOrderAmount.toFixed(2)}. Admin review is recommended before supply.`
      : `${String(customerRows[0]?.name ?? order.customer_name ?? "This customer")} has no outstanding debt in the verified customer ledger. The new order is GH\u20B5${newOrderAmount.toFixed(2)}.`;

    return Response.json({
      order,
      customer: customerRows[0] ?? null,
      customerIdentified: true,
      previousOutstanding,
      newOrderAmount,
      potentialExposure,
      debts,
      paymentHistory,
      historicalOrders,
      aiSummary,
      recommendedDecision,
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Credit decision details are required." }, { status: 400 });
    const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
    const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
    const decision = typeof body.decision === "string" ? body.decision : "";
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !["approved", "held", "request_payment", "special_credit"].includes(decision)) {
      return Response.json({ error: "Choose a valid order and credit decision." }, { status: 400 });
    }
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if ((decision === "approved" || decision === "special_credit") && !reason) {
      return Response.json({ error: "Record a reason for approving or using special credit terms." }, { status: 400 });
    }
    const previousOutstanding = numeric(body.previousOutstanding);
    const newOrderAmount = numeric(body.newOrderAmount);
    const potentialExposure = numeric(body.potentialExposure);
    const aiSummary = typeof body.aiSummary === "string" ? body.aiSummary : "";

    const created = await supabaseRequest<Array<Record<string, unknown>>>(
      "/rest/v1/order_credit_decisions?select=*",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          order_id: orderId,
          customer_id: customerId || null,
          previous_outstanding: previousOutstanding,
          new_order_amount: newOrderAmount,
          potential_exposure: potentialExposure,
          decision,
          reason,
          ai_summary: aiSummary,
          decided_by: "admin",
        }),
      },
    );
    await supabaseRequest(`/rest/v1/admin_orders?id=eq.${encodeURIComponent(orderId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        credit_hold_status:
          decision === "held"
            ? "held"
            : decision === "request_payment"
              ? "payment_requested"
              : decision === "special_credit"
                ? "approved_special"
                : "none",
      }),
    });
    await supabaseRequest("/rest/v1/financial_audit_log", {
      method: "POST",
      body: JSON.stringify({
        entity_type: "order_credit_decision",
        entity_id: orderId,
        action: decision,
        old_value: null,
        new_value: { decision, previousOutstanding, newOrderAmount, potentialExposure },
        reason,
        actor: "admin",
      }),
    });
    return Response.json({ decision: created[0] }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
