import type { Metadata } from "next";
import { isEmailDeliveryConfigured } from "@/lib/env";
import { VerifyEmailPanel } from "./verify-email-panel";

export const metadata: Metadata = {
  title: "Verify Email",
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    email?: string;
    registered?: string;
    reason?: string;
  }>;
}) {
  const params = await searchParams;
  const emailConfigured = isEmailDeliveryConfigured();

  return (
    <VerifyEmailPanel
      email={params.email?.trim() ?? ""}
      emailConfigured={emailConfigured}
      justRegistered={params.registered === "1"}
      requiredForLogin={params.reason === "required"}
    />
  );
}
