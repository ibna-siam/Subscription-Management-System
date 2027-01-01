import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Subscription Ledger",
    template: "%s | Subscription Ledger",
  },
  description:
    "Multi-tenant subscription management, renewal operations, RBAC governance, and multi-currency exchange rate ledger.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
