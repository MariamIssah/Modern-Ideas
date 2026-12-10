"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";

let boundaryMountVersion = 0;

export function CustomerAccessBoundary({ children }: { children: ReactNode }) {
  useEffect(() => {
    const currentVersion = ++boundaryMountVersion;
    let lockRequested = false;
    const lockAccess = () => {
      if (lockRequested) return;
      lockRequested = true;
      void fetch("/api/customer/access/lock", { method: "POST", keepalive: true })
        .then((response) => {
          if (!response.ok) console.error("Could not lock customer access after leaving My Orders.");
        })
        .catch((error: unknown) => {
          console.error("Could not lock customer access after leaving My Orders:", error);
        });
    };
    const handlePageHide = () => lockAccess();

    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      queueMicrotask(() => {
        if (boundaryMountVersion === currentVersion) lockAccess();
      });
    };
  }, []);

  return children;
}
