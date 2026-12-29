"use client";

import { Icon } from "./icon";

export const PrintButton = ({ label = "Print or save as PDF" }: { label?: string }) => (
  <button type="button" className="plain" onClick={() => window.print()}>
    <Icon name="print" /> {label}
  </button>
);
