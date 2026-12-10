import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { getCatalogueSeries, supabaseRequest, type Publication } from "../../../lib/supabase";

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const publications = await supabaseRequest<Publication[]>(
      "/rest/v1/catalog_publications?select=id,name&order=name",
    );
    return Response.json({ publications });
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
    const name =
      typeof body === "object" && body !== null && "name" in body && typeof body.name === "string"
        ? body.name.trim()
        : "";
    if (!name || name.length > 120) {
      return Response.json({ error: "Publication name must be between 1 and 120 characters." }, { status: 400 });
    }

    const currentNames = await getCatalogueSeries();
    if (currentNames.some((currentName) => currentName.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      return Response.json({ error: "This publication already exists." }, { status: 409 });
    }

    const created = await supabaseRequest<Publication[]>(
      "/rest/v1/catalog_publications?select=id,name",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ name }),
      },
    );
    return Response.json({ publication: created[0] }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
