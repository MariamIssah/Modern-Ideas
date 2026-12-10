import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

type SupportTicket = {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: "new" | "in_progress" | "resolved";
  created_at: string;
  updated_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const tickets = await supabaseRequest<SupportTicket[]>(
      "/rest/v1/support_tickets?select=*&order=created_at.desc&limit=200",
    );
    return Response.json({ tickets });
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
    if (!isRecord(body) || typeof body.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)) {
      return Response.json({ error: "Choose a valid support ticket." }, { status: 400 });
    }
    if (body.status !== "new" && body.status !== "in_progress" && body.status !== "resolved") {
      return Response.json({ error: "Choose a valid support status." }, { status: 400 });
    }
    const updated = await supabaseRequest<SupportTicket[]>(
      `/rest/v1/support_tickets?id=eq.${encodeURIComponent(body.id)}&select=*`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: body.status, updated_at: new Date().toISOString() }),
      },
    );
    if (!updated[0]) return Response.json({ error: "Support ticket was not found." }, { status: 404 });
    return Response.json({ ticket: updated[0] });
  } catch (error) {
    return apiError(error);
  }
}
