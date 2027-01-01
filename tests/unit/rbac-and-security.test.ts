import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env";
import {
  ConfigurationError,
  ForbiddenError,
  toSafeErrorPayload,
} from "@/lib/errors";
import { sanitizeNextRedirectPath } from "@/lib/navigation";
import { REDACTED_VALUE, redactSensitiveData } from "@/lib/redact";
import {
  assertCanAssignRole,
  assertCanManageMember,
  hasRolePermission,
} from "@/modules/rbac/permissions";

describe("Five-Role RBAC Matrix & Privilege Escalation Rules", () => {
  it("grants Owner full organization, member, settings, FX, and audit access", () => {
    expect(
      hasRolePermission("owner", {
        organization: ["read", "update", "delete", "transfer_ownership"],
        members: ["read", "invite", "cancel_invitation", "update_role", "remove"],
        settings: ["read", "update", "manage_currency"],
        activity_logs: ["read"],
      }),
    ).toBe(true);
  });

  it("restricts Admin from protected ownership and organization destruction actions", () => {
    expect(
      hasRolePermission("admin", {
        organization: ["read", "update"],
        members: ["read", "invite", "update_role", "remove"],
        settings: ["read", "update", "manage_currency"],
        activity_logs: ["read"],
      }),
    ).toBe(true);

    expect(
      hasRolePermission("admin", { organization: ["delete"] }),
    ).toBe(false);
    expect(
      hasRolePermission("admin", { organization: ["transfer_ownership"] }),
    ).toBe(false);
  });

  it("restricts Manager to operational management and FX rates without staff mutations or audit logs", () => {
    expect(
      hasRolePermission("manager", {
        organization: ["read"],
        members: ["read"],
        settings: ["read", "manage_currency"],
        payments: ["read", "record", "refund"],
      }),
    ).toBe(true);

    expect(hasRolePermission("manager", { members: ["invite"] })).toBe(false);
    expect(hasRolePermission("manager", { settings: ["update"] })).toBe(false);
    expect(hasRolePermission("manager", { activity_logs: ["read"] })).toBe(
      false,
    );
  });

  it("restricts Staff to limited operational duties without refunds, staff directory, settings, or FX mutations", () => {
    expect(
      hasRolePermission("staff", {
        organization: ["read"],
        customers: ["read", "create", "update"],
        sales: ["read", "create", "update"],
        payments: ["read", "record"],
      }),
    ).toBe(true);

    expect(hasRolePermission("staff", { payments: ["refund"] })).toBe(false);
    expect(hasRolePermission("staff", { members: ["read"] })).toBe(false);
    expect(
      hasRolePermission("staff", { settings: ["manage_currency"] }),
    ).toBe(false);
    expect(hasRolePermission("staff", { activity_logs: ["read"] })).toBe(false);
  });

  it("enforces strict read-only behavior for Viewer across every resource", () => {
    expect(
      hasRolePermission("viewer", {
        organization: ["read"],
        members: ["read"],
        settings: ["read"],
        customers: ["read"],
        products: ["read"],
        sales: ["read"],
        subscriptions: ["read"],
        renewals: ["read"],
        payments: ["read"],
        reports: ["read"],
      }),
    ).toBe(true);

    expect(hasRolePermission("viewer", { customers: ["create"] })).toBe(false);
    expect(hasRolePermission("viewer", { members: ["invite"] })).toBe(false);
    expect(
      hasRolePermission("viewer", { settings: ["manage_currency"] }),
    ).toBe(false);
    expect(hasRolePermission("viewer", { activity_logs: ["read"] })).toBe(
      false,
    );
  });

  it("prevents privilege escalation when assigning or modifying member roles", () => {
    // Admin can manage/assign manager, staff, viewer
    expect(() => assertCanAssignRole("admin", "manager")).not.toThrow();
    expect(() => assertCanAssignRole("admin", "staff")).not.toThrow();
    expect(() => assertCanAssignRole("admin", "viewer")).not.toThrow();
    expect(() => assertCanManageMember("admin", "manager")).not.toThrow();

    // Admin CANNOT assign or modify owner or peer admin
    expect(() => assertCanAssignRole("admin", "owner")).toThrow(ForbiddenError);
    expect(() => assertCanAssignRole("admin", "admin")).toThrow(ForbiddenError);
    expect(() => assertCanManageMember("admin", "owner")).toThrow(
      ForbiddenError,
    );
    expect(() => assertCanManageMember("admin", "admin")).toThrow(
      ForbiddenError,
    );

    // Staff/Manager/Viewer cannot assign any role
    expect(() => assertCanAssignRole("manager", "viewer")).toThrow(
      ForbiddenError,
    );
    expect(() => assertCanAssignRole("staff", "staff")).toThrow(ForbiddenError);
    expect(() => assertCanAssignRole("viewer", "viewer")).toThrow(
      ForbiddenError,
    );
  });
});

describe("Environment Validation, Secret Redaction & Redirect Safety", () => {
  const validEnv = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://app:secretpass@ep-cool.neon.tech/neondb?sslmode=require",
    BETTER_AUTH_SECRET: "a".repeat(36),
    BETTER_AUTH_URL: "http://localhost:3000",
    APPLICATION_URL: "http://localhost:3000",
  };

  it("validates well-formed server env and rejects weak secrets or leaked NEXT_PUBLIC secrets", () => {
    const parsed = parseServerEnv(validEnv);
    expect(parsed.NODE_ENV).toBe("test");

    expect(() =>
      parseServerEnv({ ...validEnv, BETTER_AUTH_SECRET: "short-secret" }),
    ).toThrow(ConfigurationError);

    expect(() =>
      parseServerEnv({ ...validEnv, DATABASE_URL: "http://not-postgres" }),
    ).toThrow(ConfigurationError);

    expect(() =>
      parseServerEnv({
        ...validEnv,
        NEXT_PUBLIC_RESEND_API_KEY: "re_secret_123456789",
      }),
    ).toThrow(ConfigurationError);
  });

  it("recursively redacts passwords, tokens, API keys, and connection strings", () => {
    const dirty = {
      actor: "user_1",
      password: "SuperSecretPassword!",
      nested: {
        invitationToken: "tok_999",
        resendApiKey: "re_live_1234567890abcdef",
        note: "Header Bearer eyJhbGciOiJIUzI1NiJ9.payload and postgresql://admin:myPass123@db.host/prod",
      },
    };

    const clean = redactSensitiveData(dirty);
    expect(clean.password).toBe(REDACTED_VALUE);
    expect(clean.nested.invitationToken).toBe(REDACTED_VALUE);
    expect(clean.nested.resendApiKey).toBe(REDACTED_VALUE);
    expect(clean.nested.note).not.toContain("myPass123");
    expect(clean.nested.note).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });

  it("hides internal error messages and ConfigurationError details from client payloads", () => {
    const configErr = new ConfigurationError(
      "DATABASE_URL missing postgresql://internal",
    );
    const { statusCode, payload } = toSafeErrorPayload(configErr, "req_test123");
    expect(statusCode).toBe(503);
    expect(payload.message).not.toContain("DATABASE_URL");
    expect(payload.correlationId).toBe("req_test123");
  });

  it("prevents open-redirect vectors in next path sanitization", () => {
    expect(sanitizeNextRedirectPath("/staff")).toBe("/staff");
    expect(sanitizeNextRedirectPath("https://evil.example")).toBe("/dashboard");
    expect(sanitizeNextRedirectPath("//evil.example")).toBe("/dashboard");
    expect(sanitizeNextRedirectPath("/\\evil.example")).toBe("/dashboard");
  });
});
