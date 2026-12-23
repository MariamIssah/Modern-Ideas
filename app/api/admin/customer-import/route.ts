import * as XLSX from "xlsx";
import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

type ImportDebt = {
  originYear: number;
  invoiceNumber: string;
  originalAmount: number;
  remainingBalance: number;
  source: string;
  debtDate: string | null;
  notes: string;
};

type ImportRow = {
  rowNumber: number;
  externalCustomerId: string;
  name: string;
  email: string;
  phone: string;
  contactPerson: string;
  customerType: "school" | "agent" | "individual";
  school: string;
  location: string;
  debts: ImportDebt[];
};

function textValue(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const found = Object.keys(record).find((name) => name.trim().toLowerCase() === key);
    if (found !== undefined) {
      const value = record[found];
      if (value !== null && value !== undefined) return String(value).trim();
    }
  }
  return "";
}

function numberValue(record: Record<string, unknown>, keys: string[]) {
  const text = textValue(record, keys).replace(/,/g, "").replace(/^[^\d.-]/, "");
  const value = Number(text);
  return Number.isFinite(value) ? value : 0;
}

function normalizeCustomerType(value: string): ImportRow["customerType"] {
  const normalized = value.toLowerCase();
  if (normalized.includes("agent")) return "agent";
  if (normalized.includes("school") || normalized.includes("organization")) return "school";
  return "individual";
}

function normalizeYear(value: string, fallback: number) {
  const match = value.match(/20\d{2}/);
  if (!match) return fallback;
  const year = Number(match[0]);
  return year >= 2020 && year <= 2100 ? year : fallback;
}

function parseRows(records: Array<Record<string, unknown>>) {
  return records.flatMap((record, index): ImportRow[] => {
    const name = textValue(record, ["name", "customer name", "customer", "customer_name", "full name"]);
    if (!name) return [];
    const email = textValue(record, ["email", "email address", "customer email", "email_address"]).toLowerCase();
    const phone = textValue(record, ["phone", "telephone", "mobile", "phone number", "phone_number"]);
    const debts: ImportDebt[] = [];
    for (const year of [2023, 2024, 2025, 2026]) {
      const amount = numberValue(record, [
        `${year} debt`,
        `${year} outstanding`,
        `${year} balance`,
        `debt ${year}`,
        `outstanding ${year}`,
      ]);
      if (amount > 0) {
        const paid = numberValue(record, [
          `${year} paid`,
          `${year} payment`,
          `${year} payments`,
        ]);
        debts.push({
          originYear: year,
          invoiceNumber: textValue(record, [`${year} invoice`, `${year} invoice number`, `${year} source invoice`]),
          originalAmount: amount,
          remainingBalance: Math.max(amount - paid, 0),
          source: textValue(record, [`${year} debt source`, "debt source", "source"]) || `Historical debt ${year}`,
          debtDate: null,
          notes: textValue(record, [`${year} notes`, "notes"]),
        });
      }
    }
    const generalDebt = numberValue(record, [
      "outstanding balance",
      "historical outstanding",
      "outstanding",
      "debt",
      "total debt",
      "balance",
    ]);
    if (generalDebt > 0 && debts.length === 0) {
      debts.push({
        originYear: normalizeYear(textValue(record, ["debt year", "year", "origin year"]), 2026),
        invoiceNumber: textValue(record, ["invoice", "invoice number", "invoice_no"]),
        originalAmount: generalDebt,
        remainingBalance: generalDebt,
        source: textValue(record, ["debt source", "source"]) || "Historical import",
        debtDate: null,
        notes: textValue(record, ["notes"]),
      });
    }
    return [{
      rowNumber: index + 2,
      externalCustomerId: textValue(record, ["customer id", "customer_id", "external id", "id", "account number"]),
      name,
      email,
      phone,
      contactPerson: textValue(record, ["contact person", "contact_person", "contact"]),
      customerType: normalizeCustomerType(textValue(record, ["customer type", "customer_type", "type", "category"])),
      school: textValue(record, ["school", "organization", "business", "company"]),
      location: textValue(record, ["location", "address", "town", "city"]),
      debts,
    }];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return Response.json({ error: "Choose a CSV or Excel file." }, { status: 400 });
      const lowerName = file.name.toLowerCase();
      if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls")) {
        return Response.json({ error: "Only CSV, XLS, and XLSX files are supported." }, { status: 400 });
      }
      if (file.size > 10 * 1024 * 1024) return Response.json({ error: "The import file must be 10 MB or smaller." }, { status: 400 });

      const buffer = new Uint8Array(await file.arrayBuffer());
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) return Response.json({ error: "The workbook does not contain a worksheet." }, { status: 400 });
      const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: "" });
      if (!records.length) return Response.json({ error: "The worksheet is empty." }, { status: 400 });
      if (records.length > 5000) return Response.json({ error: "Import at most 5,000 customer rows at once." }, { status: 400 });

      const rows = parseRows(records);
      if (!rows.length) return Response.json({ error: "No customer rows were found. Include a name column." }, { status: 400 });
      const batch = await supabaseRequest<Array<{ id: string }>>(
        "/rest/v1/customer_import_batches?select=id",
        {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            file_name: file.name,
            imported_by: "admin",
            status: "review",
            total_rows: rows.length,
            imported_rows: 0,
            duplicate_rows: 0,
          }),
        },
      );
      const batchId = batch[0]?.id;
      if (!batchId) throw new Error("The import batch could not be created.");

      const preview = [];
      let duplicateCount = 0;
      for (const row of rows) {
        let matches: Array<{ id: string; name: string; email: string | null; phone: string }> = [];
        if (row.externalCustomerId) {
          matches = await supabaseRequest<Array<{ id: string; name: string; email: string | null; phone: string }>>(
            `/rest/v1/customers?external_customer_id=eq.${encodeURIComponent(row.externalCustomerId)}&select=id,name,email,phone&limit=5`,
          );
        }
        if (!matches.length && row.email) {
          matches = await supabaseRequest<Array<{ id: string; name: string; email: string | null; phone: string }>>(
            `/rest/v1/customers?email=eq.${encodeURIComponent(row.email)}&select=id,name,email,phone&limit=5`,
          );
        }
        if (!matches.length && row.phone) {
          matches = await supabaseRequest<Array<{ id: string; name: string; email: string | null; phone: string }>>(
            `/rest/v1/customers?phone=eq.${encodeURIComponent(row.phone)}&select=id,name,email,phone&limit=5`,
          );
        }

        const status = matches.length ? "duplicate" : "pending";
        if (matches.length) duplicateCount++;
        const inserted = await supabaseRequest<Array<{ id: string }>>(
          "/rest/v1/customer_import_rows",
          {
            method: "POST",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({
              batch_id: batchId,
              row_number: row.rowNumber,
              external_customer_id: row.externalCustomerId || null,
              name: row.name,
              email: row.email || null,
              phone: row.phone,
              contact_person: row.contactPerson,
              customer_type: row.customerType,
              school: row.school,
              location: row.location,
              debts_json: row.debts,
              status,
              match_customer_id: matches[0]?.id ?? null,
              match_reason: matches.length
                ? matches.length === 1
                  ? "Exact external ID, email, or phone match"
                  : "Multiple possible matches require verification"
                : "",
              normalized_json: row,
            }),
          },
        );
        preview.push({
          id: inserted[0]?.id ?? "",
          rowNumber: row.rowNumber,
          externalCustomerId: row.externalCustomerId,
          name: row.name,
          email: row.email,
          phone: row.phone,
          customerType: row.customerType,
          debts: row.debts,
          status,
          possibleMatches: matches,
        });
      }
      await supabaseRequest(`/rest/v1/customer_import_batches?id=eq.${batchId}`, {
        method: "PATCH",
        body: JSON.stringify({ duplicate_rows: duplicateCount }),
      });
      return Response.json({ batchId, fileName: file.name, totalRows: rows.length, duplicateRows: duplicateCount, preview });
    }

    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Import details are required." }, { status: 400 });
    const batchId = typeof body.batchId === "string" ? body.batchId.trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(batchId)) return Response.json({ error: "Choose a valid import batch." }, { status: 400 });
    const approvedRowIds = Array.isArray(body.approvedRowIds)
      ? body.approvedRowIds.filter((value): value is string => typeof value === "string")
      : [];

    const rows = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/customer_import_rows?batch_id=eq.${batchId}&status=in.(pending,approved)&select=*`,
    );
    if (!approvedRowIds.length) {
      await supabaseRequest(`/rest/v1/customer_import_rows?batch_id=eq.${batchId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "skipped" }),
      });
      return Response.json({ importedRows: 0, skippedRows: rows.length });
    }

    let imported = 0;
    for (const row of rows) {
      if (!approvedRowIds.includes(String(row.id))) continue;
      const name = String(row.name ?? "").trim();
      if (!name) continue;
      const email = String(row.email ?? "").trim().toLowerCase();
      const externalCustomerId = String(row.external_customer_id ?? "").trim();
      let customerId: string | null = null;
      if (externalCustomerId) {
        const matches = await supabaseRequest<Array<{ id: string }>>(
          `/rest/v1/customers?external_customer_id=eq.${encodeURIComponent(externalCustomerId)}&select=id&limit=1`,
        );
        customerId = matches[0]?.id ?? null;
      }
      if (!customerId && email) {
        const matches = await supabaseRequest<Array<{ id: string }>>(
          `/rest/v1/customers?email=eq.${encodeURIComponent(email)}&select=id&limit=1`,
        );
        customerId = matches[0]?.id ?? null;
      }

      if (!customerId) {
        const created = await supabaseRequest<Array<{ id: string }>>(
          "/rest/v1/customers?select=id",
          {
            method: "POST",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({
              external_customer_id: externalCustomerId || null,
              name,
              email: email || null,
              phone: String(row.phone ?? ""),
              contact_person: String(row.contact_person ?? ""),
              school: String(row.school ?? ""),
              location: String(row.location ?? ""),
              customer_type: String(row.customer_type ?? "individual"),
              account_status: "unregistered",
              registration_status: "historical",
              import_batch_id: batchId,
            }),
          },
        );
        customerId = created[0]?.id ?? null;
      }
      if (!customerId) throw new Error(`Customer row ${row.row_number} could not be imported.`);

      const debts = Array.isArray(row.debts_json) ? row.debts_json as ImportDebt[] : [];
      for (const debt of debts) {
        if (!debt || !Number.isFinite(debt.originalAmount) || debt.originalAmount <= 0) continue;
        await supabaseRequest(
          "/rest/v1/customer_debts",
          {
            method: "POST",
            body: JSON.stringify({
              customer_id: customerId,
              origin_year: debt.originYear,
              invoice_number: debt.invoiceNumber || "",
              source: debt.source || "Historical import",
              original_amount: debt.originalAmount,
              remaining_balance: debt.remainingBalance >= 0 ? debt.remainingBalance : debt.originalAmount,
              status: debt.remainingBalance <= 0 ? "paid" : debt.remainingBalance < debt.originalAmount ? "part_paid" : "unpaid",
              debt_date: debt.debtDate,
              notes: debt.notes || "",
              import_batch_id: batchId,
            }),
          },
        );
      }
      await supabaseRequest(`/rest/v1/customer_import_rows?id=eq.${String(row.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "imported", match_customer_id: customerId }),
      });
      imported++;
    }

    await supabaseRequest(`/rest/v1/customer_import_batches?id=eq.${batchId}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: "imported",
        imported_rows: imported,
        completed_at: new Date().toISOString(),
      }),
    });
    return Response.json({ importedRows: imported });
  } catch (error) {
    return apiError(error);
  }
}
