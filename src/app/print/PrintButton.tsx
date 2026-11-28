"use client";

import { Printer } from "lucide-react";
import { Btn } from "@/app/build/ui";

export function PrintButton() {
  return (
    <Btn onClick={() => window.print()}>
      <Printer size={20} aria-hidden="true" /> Print
    </Btn>
  );
}
