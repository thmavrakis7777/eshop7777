"use client";

import Form from "next/form";
import type { ReactNode } from "react";

/**
 * A list's search-and-filters row. Picking from a drop-down applies at once;
 * typed text waits for Enter or the button. Navigates without reloading the
 * whole admin.
 */
export function FilterForm({ action, className, children }: { action: string; className?: string; children: ReactNode }) {
  return (
    <Form
      action={action}
      className={className}
      onChange={(e) => {
        if ((e.target as unknown) instanceof HTMLSelectElement) e.currentTarget.requestSubmit();
      }}
    >
      {children}
    </Form>
  );
}
