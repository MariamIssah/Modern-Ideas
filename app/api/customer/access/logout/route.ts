import { clearCustomerCookie } from "../../../../lib/customer-auth";

export async function POST() {
  const response = Response.json({ authenticated: false });
  clearCustomerCookie(response);
  return response;
}
