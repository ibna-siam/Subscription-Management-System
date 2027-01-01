import type { Metadata } from "next";
import { isEmailDeliveryConfigured } from "@/lib/env";
import { sanitizeNextRedirectPath } from "@/lib/navigation";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Create Account",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextRedirectPath(params.next, "/onboarding");
  const emailConfigured = isEmailDeliveryConfigured();

  return (
    <RegisterForm nextPath={nextPath} emailConfigured={emailConfigured} />
  );
}
