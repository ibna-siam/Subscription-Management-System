import type { Metadata } from "next";
import { isEmailDeliveryConfigured } from "@/lib/env";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot Password",
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm emailConfigured={isEmailDeliveryConfigured()} />;
}
