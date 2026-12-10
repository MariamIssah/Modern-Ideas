export const customerDirectoryMigrationError =
  "Customer directory setup is pending. Apply 20261208190000_customer_directory.sql in filename order.";

export function isMissingCustomerTypeColumn(error: unknown) {
  return error instanceof Error
    && error.message.includes("column customers.customer_type does not exist");
}
