import type { Metadata } from "next";
import { sanitizeNextRedirectPath } from "@/lib/navigation";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign In",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    reset?: string;
    verified?: string;
  }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextRedirectPath(params.next, "/dashboard");

  return (
    <LoginForm
      nextPath={nextPath}
      resetSuccess={params.reset === "success"}
      verifiedSuccess={params.verified === "1"}
    />
  );
}
