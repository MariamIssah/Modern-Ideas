import { isSameOriginRequest } from "../../../../lib/admin-api";
import { clearCustomerAccessCookie } from "../../../../lib/customer-auth";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Customer access must be locked from this website." }, { status: 403 });
  }

  const response = Response.json({ authenticated: false });
  clearCustomerAccessCookie(response);
  return response;
}
