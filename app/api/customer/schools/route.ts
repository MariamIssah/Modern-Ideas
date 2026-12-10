import { apiError } from "../../../lib/admin-api";
import { isMissingCustomerTypeColumn } from "../../../lib/customer-directory";
import { isSupabaseConfigured, supabaseRequest } from "../../../lib/supabase";

type SchoolRecord = {
  name: string;
};

export async function GET() {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: "School search is temporarily unavailable." }, { status: 503 });
  }

  try {
    const records = await supabaseRequest<SchoolRecord[]>(
      "/rest/v1/customers?customer_type=eq.school&select=name&order=name.asc",
    );
    const schools = Array.from(new Set(records.map((record) => record.name.trim()).filter(Boolean)));
    return Response.json({ schools });
  } catch (error) {
    if (isMissingCustomerTypeColumn(error)) {
      try {
        const legacyRecords = await supabaseRequest<Array<{ school: string }>>(
          "/rest/v1/customers?select=school&order=school.asc",
        );
        const schools = Array.from(new Set(legacyRecords.map((record) => record.school.trim()).filter(Boolean)));
        return Response.json({ schools });
      } catch (fallbackError) {
        return apiError(fallbackError);
      }
    }
    return apiError(error);
  }
}
