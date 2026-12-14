"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";

/** A submit button that asks for confirmation before its form submits. */
export function ConfirmSubmitButton({
  message,
  children,
  variant = "secondary",
}: {
  message: string;
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  return (
    <Button
      type="submit"
      size="sm"
      variant={variant}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </Button>
  );
}
