import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

export type AdminCreditRequest = {
  id: string;
  order_id: string;
  customer_id: string;
  amount: number;
  notes: string;
  status: "requested" | "approved" | "rejected";
  reviewed_by: string;
  reviewed_at: string | null;
  created_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const creditRequests = await supabaseRequest<AdminCreditRequest[]>(
      "/rest/v1/admin_order_credit_requests?select=*&order=created_at.desc&limit=200",
    );
    return Response.json({ creditRequests });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)
      || typeof body.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)
      || (body.status !== "approved" && body.status !== "rejected")) {
      return Response.json({ error: "Choose a valid credit request and approval status." }, { status: 400 });
    }

    const requests = await supabaseRequest<AdminCreditRequest[]>(
      `/rest/v1/admin_order_credit_requests?id=eq.${encodeURIComponent(body.id)}&status=eq.requested&select=*`,
    );
    if (!requests[0]) return Response.json({ error: "This credit request was already reviewed or does not exist." }, { status: 409 });

    const updated = await supabaseRequest<AdminCreditRequest[]>(
      `/rest/v1/admin_order_credit_requests?id=eq.${encodeURIComponent(body.id)}&status=eq.requested&select=*`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: body.status, reviewed_by: "admin", reviewed_at: new Date().toISOString() }),
      },
    );
    if (!updated[0]) return Response.json({ error: "This credit request was already reviewed." }, { status: 409 });
    return Response.json({ creditRequest: updated[0] });
  } catch (error) {
    return apiError(error);
  }
}
