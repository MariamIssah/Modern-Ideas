import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export async function GET(request: Request) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const url = new URL(request.url);
    const customerId = url.searchParams.get("customerId") ?? "";
    const year = url.searchParams.get("year") ?? "";
    const search = url.searchParams.get("search") ?? "";
    const [customers, debts, repayments, allocations] = await Promise.all([
      supabaseRequest<Array<Record<string, unknown>>>(
        "/rest/v1/customers?select=id,name,email,phone,school,location,customer_type,registration_status,external_customer_id&order=name.asc",
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/customer_debts?select=*&${customerId ? `customer_id=eq.${encodeURIComponent(customerId)}&` : ""}${year ? `origin_year=eq.${encodeURIComponent(year)}&` : ""}${search ? `or=(invoice_number.ilike.*${encodeURIComponent(search)}*)&` : ""}order=origin_year.asc,created_at.desc`,
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/customer_repayments?select=*&${customerId ? `customer_id=eq.${encodeURIComponent(customerId)}&` : ""}order=received_at.desc`,
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        "/rest/v1/customer_repayment_allocations?select=*&order=created_at.desc",
      ),
    ]);
    return Response.json({
      customers,
      debts,
      repayments,
      allocations,
      totalOutstanding: debts
        .filter((debt) => debt.status === "unpaid" || debt.status === "part_paid")
        .reduce((sum, debt) => sum + number(debt.remaining_balance), 0),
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
    if (!isRecord(body)) return Response.json({ error: "Debt details are required." }, { status: 400 });
    const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
    const amount = number(body.amount);
    if (!/^[0-9a-f-]{36}$/i.test(customerId)) return Response.json({ error: "Choose a valid customer." }, { status: 400 });
    if (amount <= 0) return Response.json({ error: "Enter an amount greater than zero." }, { status: 400 });

    if (body.type === "debt") {
      const originYear = number(body.originYear);
      const originalAmount = number(body.originalAmount);
      if (!Number.isInteger(originYear) || originYear < 2020 || originYear > 2100) {
        return Response.json({ error: "Enter a valid debt year." }, { status: 400 });
      }
      if (originalAmount <= 0) return Response.json({ error: "Enter a valid original debt amount." }, { status: 400 });
      const created = await supabaseRequest<Array<Record<string, unknown>>>(
        "/rest/v1/customer_debts?select=*",
        {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            customer_id: customerId,
            origin_year: originYear,
            invoice_number: typeof body.invoiceNumber === "string" ? body.invoiceNumber.trim() : "",
            source: typeof body.source === "string" ? body.source.trim() : "Historical debt",
            original_amount: originalAmount,
            remaining_balance: originalAmount,
            status: "unpaid",
            debt_date: typeof body.debtDate === "string" && body.debtDate ? body.debtDate : null,
            notes: typeof body.notes === "string" ? body.notes.trim() : "",
          }),
        },
      );
      return Response.json({ debt: created[0] }, { status: 201 });
    }

    if (body.type === "repayment") {
      const allocations = Array.isArray(body.allocations) ? body.allocations : [];
      const allocationTotal = allocations.reduce((sum: number, item: unknown) => {
        if (!isRecord(item)) return sum;
        return sum + number(item.amount);
      }, 0);
      if (allocationTotal !== amount) {
        return Response.json({ error: "Repayment allocations must equal the repayment amount." }, { status: 400 });
      }
      const paymentMethod = body.paymentMethod;
      if (!["cash", "momo", "bank_transfer", "credit_adjustment"].includes(String(paymentMethod))) {
        return Response.json({ error: "Choose a valid payment method." }, { status: 400 });
      }
      const created = await supabaseRequest<Array<{ id: string }>>(
        "/rest/v1/customer_repayments?select=id",
        {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            customer_id: customerId,
            amount,
            payment_method: paymentMethod,
            reference: typeof body.reference === "string" ? body.reference.trim() : "",
            notes: typeof body.notes === "string" ? body.notes.trim() : "",
            received_by: "admin",
            recorded_by: "admin",
            received_at: typeof body.receivedAt === "string" && body.receivedAt
              ? body.receivedAt
              : new Date().toISOString(),
          }),
        },
      );
      const repaymentId = created[0]?.id;
      if (!repaymentId) throw new Error("The repayment was created but could not be returned.");

      for (const item of allocations) {
        if (!isRecord(item)) continue;
        const debtId = typeof item.debtId === "string" ? item.debtId : "";
        const allocationAmount = number(item.amount);
        if (!/^[0-9a-f-]{36}$/i.test(debtId) || allocationAmount <= 0) {
          throw new Error("A repayment allocation is invalid.");
        }
        await supabaseRequest("/rest/v1/customer_repayment_allocations", {
          method: "POST",
          body: JSON.stringify({
            repayment_id: repaymentId,
            debt_id: debtId,
            amount: allocationAmount,
          }),
        });
      }
      await supabaseRequest("/rest/v1/financial_audit_log", {
        method: "POST",
        body: JSON.stringify({
          entity_type: "customer_repayment",
          entity_id: repaymentId,
          action: "recorded",
          old_value: null,
          new_value: { customerId, amount, allocations },
          reason: typeof body.notes === "string" ? body.notes.trim() : "",
          actor: "admin",
        }),
      });
      return Response.json({ repaymentId }, { status: 201 });
    }

    return Response.json({ error: "Choose debt or repayment." }, { status: 400 });
  } catch (error) {
    return apiError(error);
  }
}
