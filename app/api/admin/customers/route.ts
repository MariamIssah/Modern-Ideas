import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { customerDirectoryMigrationError, isMissingCustomerTypeColumn } from "../../../lib/customer-directory";
import { customerContactMigrationError, isMissingContactPersonColumn } from "../../../lib/customer-contact";
import { supabaseRequest } from "../../../lib/supabase";

export type AdminCustomer = {
  id: string;
  email: string | null;
  name: string;
  contact_person: string;
  phone: string;
  school: string;
  location: string;
  customer_type: "school" | "agent" | "individual";
  created_at: string;
};

type CustomerInput = {
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  school: string;
  location: string;
  customer_type: AdminCustomer["customer_type"];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(record: Record<string, unknown>, key: string, maxLength: number) {
  const value = typeof record[key] === "string" ? record[key].trim() : "";
  return value.length <= maxLength ? value : "";
}

function parseCustomerInput(body: Record<string, unknown>): { input: CustomerInput } | { error: string } {
  const name = readText(body, "name", 180);
  const contactPerson = readText(body, "contact_person", 180);
  const email = readText(body, "email", 254).toLowerCase();
  const phone = readText(body, "phone", 40);
  const school = readText(body, "school", 180);
  const location = readText(body, "location", 180);
  const customerType = body.customer_type;

  if (!name || !contactPerson || (typeof body.name === "string" && body.name.trim().length > 180)
    || (typeof body.contact_person === "string" && body.contact_person.trim().length > 180)) {
    return { error: "Enter a customer name and contact person up to 180 characters each." };
  }
  if (!email || (typeof body.email === "string" && body.email.trim().length > 254)) {
    return { error: "Email address must be 254 characters or fewer." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (!phone || (typeof body.phone === "string" && body.phone.trim().length > 40)) {
    return { error: "Phone number is required and must be 40 characters or fewer." };
  }
  if (typeof body.school === "string" && body.school.trim().length > 180) {
    return { error: "School or organization must be 180 characters or fewer." };
  }
  if (!location || (typeof body.location === "string" && body.location.trim().length > 180)) {
    return { error: "Location is required and must be 180 characters or fewer." };
  }
  if (customerType !== "school" && customerType !== "agent" && customerType !== "individual") {
    return { error: "Choose a valid customer type." };
  }

  return {
    input: {
      name,
      contact_person: contactPerson,
      email,
      phone,
      school,
      location,
      customer_type: customerType,
    },
  };
}

async function loadCustomers(includeContactPerson: boolean, includeCustomerType: boolean) {
  const fields = ["id", "email", "name", "phone", "school", "location"];
  if (includeContactPerson) fields.push("contact_person");
  if (includeCustomerType) fields.push("customer_type");
  fields.push("created_at");
  return supabaseRequest<Array<Record<string, unknown>>>(
    `/rest/v1/customers?select=${fields.join(",")}&order=name.asc`,
  );
}

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const customers = await supabaseRequest<AdminCustomer[]>(
      "/rest/v1/customers?select=id,email,name,contact_person,phone,school,location,customer_type,created_at&order=name.asc",
    );
    return Response.json({ customers, directorySchemaReady: true });
  } catch (error) {
    if (isMissingCustomerTypeColumn(error) || isMissingContactPersonColumn(error)) {
      try {
        let missingType = isMissingCustomerTypeColumn(error);
        let missingContact = isMissingContactPersonColumn(error);
        let legacyCustomers: Array<Record<string, unknown>>;
        try {
          legacyCustomers = await loadCustomers(!missingContact, !missingType);
        } catch (legacyError) {
          if (!isMissingCustomerTypeColumn(legacyError) && !isMissingContactPersonColumn(legacyError)) throw legacyError;
          missingType ||= isMissingCustomerTypeColumn(legacyError);
          missingContact ||= isMissingContactPersonColumn(legacyError);
          legacyCustomers = await loadCustomers(false, false);
        }
        return Response.json({
          customers: legacyCustomers.map((customer) => ({
            id: String(customer.id),
            email: typeof customer.email === "string" ? customer.email : null,
            name: String(customer.name ?? ""),
            contact_person: typeof customer.contact_person === "string" ? customer.contact_person : "",
            phone: String(customer.phone ?? ""),
            school: String(customer.school ?? ""),
            location: String(customer.location ?? ""),
            customer_type: customer.customer_type === "school" || customer.customer_type === "agent"
              ? customer.customer_type
              : "individual" as const,
            created_at: String(customer.created_at ?? ""),
          })),
          directorySchemaReady: false,
          directoryWarning: [
            missingType ? customerDirectoryMigrationError : "",
            missingContact ? customerContactMigrationError : "",
          ].filter(Boolean).join(" "),
        });
      } catch (fallbackError) {
        return apiError(fallbackError);
      }
    }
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
    if (!isRecord(body)) return Response.json({ error: "Customer details are required." }, { status: 400 });

    const parsed = parseCustomerInput(body);
    if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
    const { input } = parsed;

    const existing = await supabaseRequest<Array<{ id: string }>>(
      `/rest/v1/customers?email=eq.${encodeURIComponent(input.email)}&select=id&limit=1`,
    );
    if (existing.length) {
      return Response.json({ error: "A customer with this email address already exists." }, { status: 409 });
    }

    const created = await supabaseRequest<AdminCustomer[]>("/rest/v1/customers?select=id,email,name,contact_person,phone,school,location,customer_type,created_at", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(input),
    });
    if (!created[0]) throw new Error("The customer was created but could not be returned.");
    return Response.json({ customer: created[0] }, { status: 201 });
  } catch (error) {
    if (isMissingCustomerTypeColumn(error) || isMissingContactPersonColumn(error)) {
      return Response.json({
        error: [isMissingCustomerTypeColumn(error) ? customerDirectoryMigrationError : "",
          isMissingContactPersonColumn(error) ? customerContactMigrationError : ""].filter(Boolean).join(" "),
      }, { status: 503 });
    }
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
    if (!isRecord(body)) return Response.json({ error: "Customer details are required." }, { status: 400 });
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return Response.json({ error: "Choose a valid customer profile." }, { status: 400 });
    }

    const parsed = parseCustomerInput(body);
    if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
    const { input } = parsed;
    const duplicate = await supabaseRequest<Array<{ id: string }>>(
      `/rest/v1/customers?email=eq.${encodeURIComponent(input.email)}&id=neq.${encodeURIComponent(id)}&select=id&limit=1`,
    );
    if (duplicate.length) {
      return Response.json({ error: "A customer with this email address already exists." }, { status: 409 });
    }

    const updated = await supabaseRequest<AdminCustomer[]>(
      `/rest/v1/customers?id=eq.${encodeURIComponent(id)}&select=id,email,name,contact_person,phone,school,location,customer_type,created_at`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...input, updated_at: new Date().toISOString() }),
      },
    );
    if (!updated[0]) return Response.json({ error: "Customer profile was not found." }, { status: 404 });
    return Response.json({ customer: updated[0] });
  } catch (error) {
    if (isMissingCustomerTypeColumn(error) || isMissingContactPersonColumn(error)) {
      return Response.json({
        error: [isMissingCustomerTypeColumn(error) ? customerDirectoryMigrationError : "",
          isMissingContactPersonColumn(error) ? customerContactMigrationError : ""].filter(Boolean).join(" "),
      }, { status: 503 });
    }
    return apiError(error);
  }
}
