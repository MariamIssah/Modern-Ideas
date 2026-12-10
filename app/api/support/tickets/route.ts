import { apiError, isSameOriginRequest } from "../../../lib/admin-api";
import { sendSupportTicketEmail } from "../../../lib/order-notifications";
import { isSupabaseConfigured, supabaseRequest } from "../../../lib/supabase";

type CreatedTicket = {
  id: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Support requests must come from this website." }, { status: 403 });
  }
  if (!isSupabaseConfigured()) {
    return Response.json({ error: "Support tickets are temporarily unavailable. Please call or email us." }, { status: 503 });
  }

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Ticket details are required." }, { status: 400 });
    if (text(body.companyWebsite)) return Response.json({ error: "The ticket could not be submitted." }, { status: 400 });

    const name = text(body.name);
    const email = text(body.email).toLowerCase();
    const phone = text(body.phone);
    const subject = text(body.subject);
    const message = text(body.message);
    if (!name || name.length > 180) return Response.json({ error: "Enter your name (up to 180 characters)." }, { status: 400 });
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (phone.length > 40) return Response.json({ error: "Phone number must be 40 characters or fewer." }, { status: 400 });
    if (!subject || subject.length > 180) return Response.json({ error: "Enter a subject (up to 180 characters)." }, { status: 400 });
    if (message.length < 10 || message.length > 4000) {
      return Response.json({ error: "Describe the issue in 10 to 4,000 characters." }, { status: 400 });
    }

    const tickets = await supabaseRequest<CreatedTicket[]>("/rest/v1/support_tickets?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name, email, phone, subject, message }),
    });
    const ticket = tickets[0];
    if (!ticket?.id) throw new Error("The support ticket was saved but could not be confirmed.");

    let notificationWarning: string | null = null;
    try {
      await sendSupportTicketEmail({ ticketId: ticket.id, name, email, phone, subject, message });
    } catch (emailError) {
      console.error(`Support ticket ${ticket.id} was saved, but its email notification failed:`, emailError);
      notificationWarning = "Your ticket was saved, but the team notification email could not be sent. Please also call us if your issue is urgent.";
    }
    return Response.json({ ticketReference: ticket.id.slice(0, 8).toUpperCase(), notificationWarning }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
