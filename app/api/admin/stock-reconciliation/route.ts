import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const [reconciliations, movements] = await Promise.all([
      supabaseRequest<Array<Record<string, unknown>>>(
        "/rest/v1/stock_reconciliations?select=*&order=reconciled_at.desc",
      ),
      supabaseRequest<Array<Record<string, unknown>>>(
        "/rest/v1/stock_movements?select=*&order=created_at.asc",
      ),
    ]);
    return Response.json({ reconciliations, movements });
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
    if (!isRecord(body)) return Response.json({ error: "Reconciliation details are required." }, { status: 400 });
    if (body.type === "resolve") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Choose a valid reconciliation." }, { status: 400 });
      const cause = typeof body.cause === "string" ? body.cause.trim() : "";
      const notes = typeof body.notes === "string" ? body.notes.trim() : "";
      if (!cause) return Response.json({ error: "Record a possible cause." }, { status: 400 });
      const updated = await supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/stock_reconciliations?id=eq.${encodeURIComponent(id)}&select=*`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: "resolved",
            cause,
            notes,
            reconciled_by: "admin",
            reconciled_at: new Date().toISOString(),
          }),
        },
      );
      return Response.json({ reconciliation: updated[0] });
    }

    const bookId = typeof body.bookId === "string" ? body.bookId.trim() : "";
    const bookTitle = typeof body.bookTitle === "string" ? body.bookTitle.trim() : "";
    const actualPhysicalStock = typeof body.actualPhysicalStock === "number" ? body.actualPhysicalStock : Number(body.actualPhysicalStock);
    if (!bookId || !bookTitle || !Number.isInteger(actualPhysicalStock) || actualPhysicalStock < 0) {
      return Response.json({ error: "Enter a valid book and actual physical stock count." }, { status: 400 });
    }
    const periodStart = typeof body.periodStart === "string" ? body.periodStart : "";
    const periodEnd = typeof body.periodEnd === "string" ? body.periodEnd : "";
    const movements = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/stock_movements?book_id=eq.${encodeURIComponent(bookId)}&select=movement_type,quantity,notes,created_at&order=created_at.asc`,
    );
    const start = periodStart ? new Date(periodStart).getTime() : null;
    const end = periodEnd ? new Date(periodEnd).getTime() : null;
    const periodMovements = movements.filter((movement) => {
      const created = new Date(String(movement.created_at)).getTime();
      return (!start || created >= start) && (!end || created <= end);
    });

    const openingStock = 0;
    let stockReceived = 0;
    let recordedSales = 0;
    let recordedReturns = 0;
    let netAdjustments = 0;
    for (const movement of periodMovements) {
      const quantity = typeof movement.quantity === "number" ? movement.quantity : Number(movement.quantity);
      if (!Number.isFinite(quantity)) continue;
      if (movement.movement_type === "incoming") stockReceived += quantity;
      else if (movement.movement_type === "supplied") recordedSales += quantity;
      else if (movement.movement_type === "returned") recordedReturns += quantity;
      else if (movement.movement_type === "adjustment") netAdjustments += quantity;
    }
    const expectedStock = openingStock + stockReceived - recordedSales + recordedReturns + netAdjustments;
    const variance = expectedStock - actualPhysicalStock;
    const created = await supabaseRequest<Array<Record<string, unknown>>>(
      "/rest/v1/stock_reconciliations?select=*",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          book_id: bookId,
          book_title: bookTitle,
          opening_stock: openingStock,
          stock_received: stockReceived,
          recorded_sales: recordedSales,
          recorded_returns: recordedReturns,
          actual_physical_stock: actualPhysicalStock,
          expected_stock: expectedStock,
          variance,
          status: variance === 0 ? "resolved" : "open",
          notes: variance === 0 ? "Physical count matched the system calculation." : "Physical count differs from the system calculation.",
          reconciled_by: "admin",
        }),
      },
    );
    await supabaseRequest("/rest/v1/financial_audit_log", {
      method: "POST",
      body: JSON.stringify({
        entity_type: "stock_reconciliation",
        entity_id: String(created[0]?.id ?? ""),
        action: variance === 0 ? "matched" : "discrepancy",
        old_value: null,
        new_value: { openingStock, stockReceived, recordedSales, recordedReturns, netAdjustments, expectedStock, actualPhysicalStock, variance },
        reason: typeof body.notes === "string" ? body.notes : "",
        actor: "admin",
      }),
    });
    return Response.json({
      reconciliation: created[0],
      calculation: { openingStock, stockReceived, recordedSales, recordedReturns, netAdjustments, expectedStock, actualPhysicalStock, variance },
    }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
