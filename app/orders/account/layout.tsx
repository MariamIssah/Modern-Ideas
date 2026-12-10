import type { ReactNode } from "react";
import { CustomerAccessBoundary } from "./CustomerAccessBoundary";

export default function CustomerAccountLayout({ children }: { children: ReactNode }) {
  return <CustomerAccessBoundary>{children}</CustomerAccessBoundary>;
}
