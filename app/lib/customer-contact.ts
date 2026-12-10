export const customerContactMigrationError =
  "Customer contact details setup is pending. Apply 20261209110000_required_customer_contact_details.sql in filename order.";

export function isMissingContactPersonColumn(error: unknown) {
  return error instanceof Error && error.message.includes("contact_person");
}
