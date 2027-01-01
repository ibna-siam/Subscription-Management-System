import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { member, organization, user } from "@/db/schema";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import {
  listActivityLogsForTenant,
  recordActivity,
} from "@/modules/activity-logs/service";
import {
  type AuthEmailObserverEvent,
  createAuthInstance,
} from "@/modules/auth/server";
import {
  addExchangeRateEntry,
  listExchangeRatesForTenant,
  resolveEffectiveExchangeRateForTenant,
} from "@/modules/exchange-rates/service";
import {
  requireAuthenticatedSession,
  requireTenantContext,
} from "@/modules/organizations/context";
import {
  createOrganizationWithOwner,
  listUserOrganizations,
  switchActiveOrganizationForSession,
  updateOrganizationSettings,
} from "@/modules/organizations/service";
import {
  acceptOrganizationInvitation,
  cancelStaffInvitation,
  changeOrganizationMemberRole,
  inviteStaffToOrganization,
  listOrganizationStaffDirectory,
  removeOrganizationMember,
} from "@/modules/rbac/staff-service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

function extractCookieHeader(response: Response): string {
  const getSetCookie = (
    response.headers as unknown as { getSetCookie?: () => string[] }
  ).getSetCookie;
  const rawCookies = getSetCookie
    ? getSetCookie.call(response.headers)
    : [response.headers.get("set-cookie") ?? ""].filter(Boolean);

  return rawCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

function extractTokenFromUrl(actionUrl: string): string {
  const parsed = new URL(actionUrl);
  const direct = parsed.searchParams.get("token");
  if (direct) return direct;
  const parts = parsed.pathname.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

describe("Phase 1 Real-PostgreSQL Integration Suite (Auth, Orgs, RBAC, Isolation, FX, Audit)", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const capturedEmails: AuthEmailObserverEvent[] = [];
  let auth: ReturnType<typeof createAuthInstance>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
    auth = createAuthInstance({
      db: harness.db,
      secret: "test_secret_key_with_more_than_32_characters_for_phase_1",
      baseURL: "http://localhost:3000",
      applicationUrl: "http://localhost:3000",
      includeNextCookies: false,
      // Explicitly omit Resend credentials to verify fail-safe missing-email warning behavior too
      emailEnvOverrides: {
        RESEND_API_KEY: "",
        EMAIL_FROM: "",
      },
      onEmailDispatched(event) {
        capturedEmails.push(event);
      },
    });
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  async function registerVerifyAndSignIn(params: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ cookieHeader: string; userId: string }> {
    const beforeCount = capturedEmails.length;

    const signUpRes = await auth.api.signUpEmail({
      body: {
        name: params.name,
        email: params.email,
        password: params.password,
      },
      asResponse: true,
    });
    expect(signUpRes.status).toBe(200);

    const verifyEvent = capturedEmails
      .slice(beforeCount)
      .find(
        (e) =>
          e.category === "email_verification" &&
          e.recipientEmail.toLowerCase() === params.email.toLowerCase(),
      );
    expect(verifyEvent).toBeDefined();
    // Verify safe fail-closed behavior when Resend is unconfigured: never pretends delivered!
    expect(verifyEvent!.outcome.delivered).toBe(false);

    // Before verification, sign-in must be blocked (403)
    const prematureSignIn = await auth.api.signInEmail({
      body: { email: params.email, password: params.password },
      asResponse: true,
    });
    expect(prematureSignIn.status).toBe(403);

    // Complete email verification using Better Auth's verification endpoint
    const verifyUrl = new URL(verifyEvent!.actionUrl);
    const token = verifyUrl.searchParams.get("token");
    expect(token).toBeTruthy();

    const verifyRes = await auth.api.verifyEmail({
      query: { token: token! },
      asResponse: true,
    });
    expect([200, 302]).toContain(verifyRes.status);

    // Sign in after verification succeeds and sets HttpOnly cookie
    const signInRes = await auth.api.signInEmail({
      body: { email: params.email, password: params.password },
      asResponse: true,
    });
    expect(signInRes.status).toBe(200);
    const rawSetCookie = signInRes.headers.get("set-cookie") ?? "";
    expect(rawSetCookie.toLowerCase()).toContain("httponly");

    const cookieHeader = extractCookieHeader(signInRes);
    const sessionCtx = await requireAuthenticatedSession({
      headers: new Headers({ cookie: cookieHeader }),
      auth,
    });
    expect(sessionCtx.user.emailVerified).toBe(true);

    return {
      cookieHeader,
      userId: sessionCtx.user.id,
    };
  }

  it("completes registration, email verification, login, session validation, and password reset", async () => {
    await expect(
      requireAuthenticatedSession({
        headers: new Headers(),
        auth,
      }),
    ).rejects.toThrow(UnauthorizedError);

    const ownerAuth = await registerVerifyAndSignIn({
      name: "Amina Rahman",
      email: "amina@alpha-subs.test",
      password: "InitialPassword123!",
    });

    // Request password reset
    const beforeResetCount = capturedEmails.length;
    const resetReq = await auth.api.requestPasswordReset({
      body: {
        email: "amina@alpha-subs.test",
        redirectTo: "/reset-password",
      },
      asResponse: true,
    });
    expect(resetReq.status).toBe(200);

    const resetEvent = capturedEmails
      .slice(beforeResetCount)
      .find((e) => e.category === "password_reset");
    expect(resetEvent).toBeDefined();
    expect(resetEvent!.outcome.delivered).toBe(false);

    const resetToken = extractTokenFromUrl(resetEvent!.actionUrl);
    expect(resetToken).toBeTruthy();

    const resetExec = await auth.api.resetPassword({
      body: {
        token: resetToken,
        newPassword: "UpdatedPassword456!",
      },
      asResponse: true,
    });
    expect(resetExec.status).toBe(200);

    // Old password rejected
    const oldLogin = await auth.api.signInEmail({
      body: {
        email: "amina@alpha-subs.test",
        password: "InitialPassword123!",
      },
      asResponse: true,
    });
    expect(oldLogin.status).not.toBe(200);

    // New password succeeds
    const newLogin = await auth.api.signInEmail({
      body: {
        email: "amina@alpha-subs.test",
        password: "UpdatedPassword456!",
      },
      asResponse: true,
    });
    expect(newLogin.status).toBe(200);
    expect(ownerAuth.userId).toBeTruthy();
  });

  it("enforces organization onboarding, multi-org switching, base-currency lock policy, invitations, 5-role RBAC, tenant isolation, FX ledger, and activity logs", async () => {
    const ownerAlpha = await registerVerifyAndSignIn({
      name: "Owner Alpha",
      email: "owner@org-alpha.test",
      password: "StrongPassword123!",
    });
    const ownerBeta = await registerVerifyAndSignIn({
      name: "Owner Beta",
      email: "owner@org-beta.test",
      password: "StrongPassword123!",
    });
    const adminUser = await registerVerifyAndSignIn({
      name: "Admin Alpha",
      email: "admin@org-alpha.test",
      password: "StrongPassword123!",
    });
    const managerUser = await registerVerifyAndSignIn({
      name: "Manager Alpha",
      email: "manager@org-alpha.test",
      password: "StrongPassword123!",
    });
    const staffUser = await registerVerifyAndSignIn({
      name: "Staff Alpha",
      email: "staff@org-alpha.test",
      password: "StrongPassword123!",
    });
    const viewerUser = await registerVerifyAndSignIn({
      name: "Viewer Alpha",
      email: "viewer@org-alpha.test",
      password: "StrongPassword123!",
    });

    const ownerAlphaSession = await requireAuthenticatedSession({
      headers: new Headers({ cookie: ownerAlpha.cookieHeader }),
      auth,
    });
    const ownerBetaSession = await requireAuthenticatedSession({
      headers: new Headers({ cookie: ownerBeta.cookieHeader }),
      auth,
    });

    // 1. Create Org Alpha (BDT) and Org Alpha Secondary (USD) + Org Beta (EUR)
    const orgAlpha = await createOrganizationWithOwner({
      actorUserId: ownerAlphaSession.user.id,
      sessionId: ownerAlphaSession.session.id,
      correlationId: "req_org_alpha_create",
      input: {
        name: "Alpha Digital Resellers",
        slug: "alpha-resellers",
        baseCurrency: "BDT",
        timezone: "Asia/Dhaka",
        contactEmail: "ops@org-alpha.test",
      },
    });

    const orgAlphaSecond = await createOrganizationWithOwner({
      actorUserId: ownerAlphaSession.user.id,
      sessionId: ownerAlphaSession.session.id,
      correlationId: "req_org_alpha2_create",
      input: {
        name: "Alpha Global Licenses",
        slug: "alpha-global",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    const orgBeta = await createOrganizationWithOwner({
      actorUserId: ownerBetaSession.user.id,
      sessionId: ownerBetaSession.session.id,
      correlationId: "req_org_beta_create",
      input: {
        name: "Beta Streaming Club",
        slug: "beta-club",
        baseCurrency: "EUR",
        timezone: "Europe/Berlin",
      },
    });

    // Duplicate slug rejected
    await expect(
      createOrganizationWithOwner({
        actorUserId: ownerBetaSession.user.id,
        sessionId: ownerBetaSession.session.id,
        correlationId: "req_dup_slug",
        input: {
          name: "Duplicate",
          slug: "alpha-resellers",
          baseCurrency: "USD",
          timezone: "UTC",
        },
      }),
    ).rejects.toThrow(ConflictError);

    // 2. Organization switching & cross-tenant switch denial
    const ownerAlphaOrgs = await listUserOrganizations(ownerAlphaSession.user.id);
    expect(ownerAlphaOrgs).toHaveLength(2);

    await expect(
      switchActiveOrganizationForSession({
        actorUserId: ownerAlphaSession.user.id,
        sessionId: ownerAlphaSession.session.id,
        targetOrganizationId: orgBeta.id,
        correlationId: "req_illegal_switch",
      }),
    ).rejects.toThrow(ForbiddenError);

    await switchActiveOrganizationForSession({
      actorUserId: ownerAlphaSession.user.id,
      sessionId: ownerAlphaSession.session.id,
      targetOrganizationId: orgAlpha.id,
      correlationId: "req_switch_back_alpha",
    });

    const alphaOwnerCtx = await requireTenantContext({
      headers: new Headers({ cookie: ownerAlpha.cookieHeader }),
      auth,
    });
    expect(alphaOwnerCtx.organization.id).toBe(orgAlpha.id);
    expect(alphaOwnerCtx.organization.id).not.toBe(orgAlphaSecond.id);

    // Client-supplied organizationId tampering MUST fail even if authenticated!
    await expect(
      requireTenantContext({
        headers: new Headers({ cookie: ownerAlpha.cookieHeader }),
        auth,
        expectedOrganizationId: orgBeta.id,
      }),
    ).rejects.toThrow(ForbiddenError);

    // 3. Invite Admin, Manager, Staff, Viewer and verify acceptance + wrong-user rejection
    const inviteRoles = [
      { user: adminUser, email: "admin@org-alpha.test", role: "admin" as const },
      {
        user: managerUser,
        email: "manager@org-alpha.test",
        role: "manager" as const,
      },
      { user: staffUser, email: "staff@org-alpha.test", role: "staff" as const },
      {
        user: viewerUser,
        email: "viewer@org-alpha.test",
        role: "viewer" as const,
      },
    ];

    for (const entry of inviteRoles) {
      const invited = await inviteStaffToOrganization({
        ctx: alphaOwnerCtx,
        input: { email: entry.email, role: entry.role },
        emailEnvOverrides: { RESEND_API_KEY: "", EMAIL_FROM: "" },
      });
      expect(invited.emailOutcome.delivered).toBe(false);

      // Beta user attempting to hijack invitation ID must be denied
      const betaSessionNow = await requireAuthenticatedSession({
        headers: new Headers({ cookie: ownerBeta.cookieHeader }),
        auth,
      });
      await expect(
        acceptOrganizationInvitation({
          sessionCtx: betaSessionNow,
          invitationId: invited.invitation.id,
        }),
      ).rejects.toThrow(ForbiddenError);

      // Intended invitee accepts and automatically activates Org Alpha
      const inviteeSession = await requireAuthenticatedSession({
        headers: new Headers({ cookie: entry.user.cookieHeader }),
        auth,
      });
      const accepted = await acceptOrganizationInvitation({
        sessionCtx: inviteeSession,
        invitationId: invited.invitation.id,
      });
      expect(accepted.organizationId).toBe(orgAlpha.id);
      expect(accepted.role).toBe(entry.role);
    }

    const adminCtx = await requireTenantContext({
      headers: new Headers({ cookie: adminUser.cookieHeader }),
      auth,
    });
    const managerCtx = await requireTenantContext({
      headers: new Headers({ cookie: managerUser.cookieHeader }),
      auth,
    });
    const staffCtx = await requireTenantContext({
      headers: new Headers({ cookie: staffUser.cookieHeader }),
      auth,
    });
    const viewerCtx = await requireTenantContext({
      headers: new Headers({ cookie: viewerUser.cookieHeader }),
      auth,
    });
    const betaOwnerCtx = await requireTenantContext({
      headers: new Headers({ cookie: ownerBeta.cookieHeader }),
      auth,
    });

    // 4. Verify 5-role RBAC & Privilege Escalation Prevention on server
    // Admin CANNOT invite an Owner or another Admin
    await expect(
      inviteStaffToOrganization({
        ctx: adminCtx,
        input: { email: "rogue-owner@org-alpha.test", role: "owner" },
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      inviteStaffToOrganization({
        ctx: adminCtx,
        input: { email: "peer-admin@org-alpha.test", role: "admin" },
      }),
    ).rejects.toThrow(ForbiddenError);

    // Staff & Viewer & Manager CANNOT invite anyone
    for (const restrictedCtx of [managerCtx, staffCtx, viewerCtx]) {
      await expect(
        inviteStaffToOrganization({
          ctx: restrictedCtx,
          input: { email: "unauth@org-alpha.test", role: "viewer" },
        }),
      ).rejects.toThrow(ForbiddenError);
    }

    // Staff CANNOT read staff directory, while Viewer and Manager CAN read it
    await expect(listOrganizationStaffDirectory(staffCtx)).rejects.toThrow(
      ForbiddenError,
    );
    const viewerDirectory = await listOrganizationStaffDirectory(viewerCtx);
    expect(viewerDirectory.members).toHaveLength(5);

    const ownerMemberRow = viewerDirectory.members.find(
      (m) => m.role === "owner",
    )!;
    const adminMemberRow = viewerDirectory.members.find(
      (m) => m.role === "admin",
    )!;
    const viewerMemberRow = viewerDirectory.members.find(
      (m) => m.role === "viewer",
    )!;

    // Admin CANNOT demote/remove Owner or modify their own Admin role to Owner
    await expect(
      changeOrganizationMemberRole({
        ctx: adminCtx,
        memberId: ownerMemberRow.memberId,
        newRole: "staff",
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      changeOrganizationMemberRole({
        ctx: adminCtx,
        memberId: adminMemberRow.memberId,
        newRole: "owner",
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      removeOrganizationMember({
        ctx: adminCtx,
        memberId: ownerMemberRow.memberId,
      }),
    ).rejects.toThrow(ForbiddenError);

    // Sole Owner CANNOT demote or remove themselves (Last-Owner Protection)
    await expect(
      changeOrganizationMemberRole({
        ctx: alphaOwnerCtx,
        memberId: ownerMemberRow.memberId,
        newRole: "admin",
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      removeOrganizationMember({
        ctx: alphaOwnerCtx,
        memberId: ownerMemberRow.memberId,
      }),
    ).rejects.toThrow(ConflictError);

    // Cross-tenant IDOR: Beta Owner trying to remove or change Alpha's memberId -> NotFoundError
    await expect(
      removeOrganizationMember({
        ctx: betaOwnerCtx,
        memberId: viewerMemberRow.memberId,
      }),
    ).rejects.toThrow(NotFoundError);

    // Invitation cancellation check
    const tempInvite = await inviteStaffToOrganization({
      ctx: adminCtx,
      input: { email: "temp@org-alpha.test", role: "staff" },
    });
    const canceled = await cancelStaffInvitation({
      ctx: adminCtx,
      invitationId: tempInvite.invitation.id,
    });
    expect(canceled.status).toBe("canceled");

    // 5. Base Currency Change Policy Boundary (allowed pre-lock, blocked post-lock)
    // Manager/Staff/Viewer cannot update org settings
    await expect(
      updateOrganizationSettings({
        ctx: managerCtx,
        input: {
          name: "Illegal Rename",
          baseCurrency: "BDT",
          timezone: "Asia/Dhaka",
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    // Before first financial transaction (baseCurrencyLockedAt === null), Admin/Owner CAN update baseCurrency
    const preLockUpdate = await updateOrganizationSettings({
      ctx: adminCtx,
      input: {
        name: "Alpha Digital Resellers Ltd",
        baseCurrency: "USD",
        timezone: "Asia/Dhaka",
        contactEmail: "finance@org-alpha.test",
      },
    });
    expect(preLockUpdate.baseCurrency).toBe("USD");

    // Simulate Phase 2 first posted financial transaction locking baseCurrencyLockedAt
    await harness.db
      .update(organization)
      .set({ baseCurrencyLockedAt: new Date("2027-01-01T08:00:00Z") })
      .where(eq(organization.id, orgAlpha.id));

    await expect(
      updateOrganizationSettings({
        ctx: alphaOwnerCtx,
        input: {
          name: "Alpha Digital Resellers Ltd",
          baseCurrency: "BDT",
          timezone: "Asia/Dhaka",
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Non-currency profile updates still succeed while base currency stays locked
    const postLockProfileUpdate = await updateOrganizationSettings({
      ctx: alphaOwnerCtx,
      input: {
        name: "Alpha Digital Resellers Global",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });
    expect(postLockProfileUpdate.timezone).toBe("UTC");

    // 6. Exchange Rate Ledger (Positive validation, Historical preservation, Correction by new record, Org isolation)
    // Staff and Viewer CANNOT add exchange rates
    for (const deniedCtx of [staffCtx, viewerCtx]) {
      await expect(
        addExchangeRateEntry({
          organizationId: orgAlpha.id,
          actorUserId: deniedCtx.user.id,
          actorRole: deniedCtx.membership.role,
          correlationId: "req_fx_denied",
          input: {
            baseCurrency: "USD",
            quoteCurrency: "BDT",
            rate: "120.00",
            effectiveAt: "2027-01-01T00:00:00Z",
            rateSource: "manual",
          },
        }),
      ).rejects.toThrow(ForbiddenError);
    }

    // Invalid self-pair & negative rate rejected
    await expect(
      addExchangeRateEntry({
        organizationId: orgAlpha.id,
        actorUserId: managerCtx.user.id,
        actorRole: managerCtx.membership.role,
        correlationId: "req_fx_same",
        input: {
          baseCurrency: "USD",
          quoteCurrency: "USD",
          rate: "1.0",
          effectiveAt: "2027-01-01T00:00:00Z",
          rateSource: "manual",
        },
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      addExchangeRateEntry({
        organizationId: orgAlpha.id,
        actorUserId: managerCtx.user.id,
        actorRole: managerCtx.membership.role,
        correlationId: "req_fx_neg",
        input: {
          baseCurrency: "USD",
          quoteCurrency: "BDT",
          rate: "-120.5",
          effectiveAt: "2027-01-01T00:00:00Z",
          rateSource: "manual",
        },
      }),
    ).rejects.toThrow(ValidationError);

    // Manager records initial rate at T1 and append-only correction at T2
    const rateT1 = await addExchangeRateEntry({
      organizationId: orgAlpha.id,
      actorUserId: managerCtx.user.id,
      actorRole: managerCtx.membership.role,
      correlationId: "req_fx_t1",
      input: {
        baseCurrency: "USD",
        quoteCurrency: "BDT",
        rate: "120.25",
        effectiveAt: "2027-01-01T01:00:00Z",
        rateSource: "manual",
        notes: "Initial January opening rate",
      },
    });

    const rateT2 = await addExchangeRateEntry({
      organizationId: orgAlpha.id,
      actorUserId: adminCtx.user.id,
      actorRole: adminCtx.membership.role,
      correlationId: "req_fx_t2",
      input: {
        baseCurrency: "USD",
        quoteCurrency: "BDT",
        rate: "121.75",
        effectiveAt: "2027-01-01T06:00:00Z",
        rateSource: "correction_entry",
        notes: "Updated mid-day treasury rate",
      },
    });

    expect(rateT1.id).not.toBe(rateT2.id);

    // Both historical records are preserved; as-of lookup resolves historically accurate rate!
    const alphaRates = await listExchangeRatesForTenant({
      organizationId: orgAlpha.id,
      actorRole: viewerCtx.membership.role,
      rawFilters: { currency: "BDT" },
    });
    expect(alphaRates.total).toBe(2);

    const effectiveAt03 = await resolveEffectiveExchangeRateForTenant({
      organizationId: orgAlpha.id,
      actorRole: staffCtx.membership.role,
      baseCurrency: "USD",
      quoteCurrency: "BDT",
      asOf: new Date("2027-01-01T03:00:00Z"),
    });
    expect(effectiveAt03?.rate).toBe("120.25000000");

    const effectiveAt09 = await resolveEffectiveExchangeRateForTenant({
      organizationId: orgAlpha.id,
      actorRole: staffCtx.membership.role,
      baseCurrency: "USD",
      quoteCurrency: "BDT",
      asOf: new Date("2027-01-01T09:00:00Z"),
    });
    expect(effectiveAt09?.rate).toBe("121.75000000");

    // Org Beta sees ZERO of Org Alpha's exchange rates!
    const betaRates = await listExchangeRatesForTenant({
      organizationId: orgBeta.id,
      actorRole: betaOwnerCtx.membership.role,
    });
    expect(betaRates.total).toBe(0);

    // 7. Activity Logs (Actor, Org isolation, Sensitive data redaction, Read access restrictions)
    await recordActivity({
      organizationId: orgAlpha.id,
      actorUserId: adminCtx.user.id,
      action: "settings.updated",
      entityType: "settings",
      entityId: orgAlpha.id,
      correlationId: "req_redaction_verify",
      metadata: {
        safeLabel: "webhook-check",
        apiKey: "re_secret_should_never_persist",
        password: "plaintext_password_123",
        invitationToken: "inv_tok_secret",
      },
    });

    // Manager, Staff, Viewer DENIED read access to activity_logs
    for (const nonAuditRole of ["manager", "staff", "viewer"] as const) {
      await expect(
        listActivityLogsForTenant({
          organizationId: orgAlpha.id,
          actorRole: nonAuditRole,
        }),
      ).rejects.toThrow(ForbiddenError);
    }

    const redactedAudit = await listActivityLogsForTenant({
      organizationId: orgAlpha.id,
      actorRole: "admin",
      rawFilters: { search: "req_redaction_verify" },
    });
    expect(redactedAudit.total).toBe(1);
    const entry = redactedAudit.items[0]!;
    expect(entry.actorUserId).toBe(adminCtx.user.id);
    expect(entry.organizationId).toBe(orgAlpha.id);
    expect(entry.metadata.safeLabel).toBe("webhook-check");
    expect(entry.metadata.apiKey).toBe("[REDACTED]");
    expect(entry.metadata.password).toBe("[REDACTED]");
    expect(entry.metadata.invitationToken).toBe("[REDACTED]");

    // Org Beta sees ONLY Org Beta logs, never Org Alpha logs
    const betaLogs = await listActivityLogsForTenant({
      organizationId: orgBeta.id,
      actorRole: "owner",
    });
    expect(
      betaLogs.items.every((item) => item.organizationId === orgBeta.id),
    ).toBe(true);

    // 8. Member Removal immediately revokes tenant context resolution
    await removeOrganizationMember({
      ctx: adminCtx,
      memberId: viewerMemberRow.memberId,
    });

    // Removed viewer's existing cookie can no longer resolve TenantContext!
    await expect(
      requireTenantContext({
        headers: new Headers({ cookie: viewerUser.cookieHeader }),
        auth,
      }),
    ).rejects.toThrow(ForbiddenError);

    const remainingMembers = await harness.db
      .select()
      .from(member)
      .where(eq(member.organizationId, orgAlpha.id));
    expect(remainingMembers).toHaveLength(4);

    const registeredUsers = await harness.db.select().from(user);
    expect(registeredUsers.length).toBeGreaterThanOrEqual(6);
  });
});
