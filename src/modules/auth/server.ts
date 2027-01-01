import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { type AppDatabase, getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { generateCorrelationId } from "@/lib/correlation";
import {
  type EmailDeliveryOutcome,
  escapeHtml,
  sendTransactionalEmail,
} from "@/lib/email";
import { getServerEnv } from "@/lib/env";
import { recordActivity } from "@/modules/activity-logs/service";
import { ac, organizationRoles } from "@/modules/rbac/permissions";

export interface AuthEmailObserverEvent {
  category: "email_verification" | "password_reset" | "staff_invitation";
  recipientEmail: string;
  actionUrl: string;
  outcome: EmailDeliveryOutcome;
}

export interface CreateAuthOptions {
  db?: AppDatabase;
  secret?: string;
  baseURL?: string;
  applicationUrl?: string;
  includeNextCookies?: boolean;
  emailEnvOverrides?: {
    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
  };
  onEmailDispatched?: (event: AuthEmailObserverEvent) => void;
}

export function createAuthInstance(options: CreateAuthOptions = {}) {
  const env =
    options.secret && options.baseURL
      ? {
          BETTER_AUTH_SECRET: options.secret,
          BETTER_AUTH_URL: options.baseURL,
          APPLICATION_URL: options.applicationUrl ?? options.baseURL,
          NODE_ENV: process.env.NODE_ENV ?? "development",
        }
      : getServerEnv();

  const db = options.db ?? getDb();
  const appUrl = (
    options.applicationUrl ??
    env.APPLICATION_URL ??
    env.BETTER_AUTH_URL
  ).replace(/\/$/, "");

  const plugins = [
    organization({
      ac,
      roles: organizationRoles,
      allowUserToCreateOrganization: true,
      invitationExpiresIn: 60 * 60 * 24 * 7, // 7 days
      schema: {
        organization: {
          additionalFields: {
            baseCurrency: {
              type: "string",
              required: true,
              defaultValue: "USD",
              input: true,
            },
            baseCurrencyLockedAt: {
              type: "date",
              required: false,
              input: false,
            },
            timezone: {
              type: "string",
              required: true,
              defaultValue: "UTC",
              input: true,
            },
            contactEmail: {
              type: "string",
              required: false,
              input: true,
            },
            contactPhone: {
              type: "string",
              required: false,
              input: true,
            },
            contactAddress: {
              type: "string",
              required: false,
              input: true,
            },
            updatedAt: {
              type: "date",
              required: false,
              input: false,
            },
          },
        },
      },
      async sendInvitationEmail(data) {
        const correlationId = generateCorrelationId();
        const inviteUrl = `${appUrl}/accept-invitation/${encodeURIComponent(data.id)}`;
        const safeOrgName = escapeHtml(data.organization.name);
        const safeInviterName = escapeHtml(data.inviter.user.name);
        const safeRole = escapeHtml(data.role);

        const outcome = await sendTransactionalEmail(
          {
            to: data.email,
            subject: `Invitation to join ${data.organization.name}`,
            category: "staff_invitation",
            correlationId,
            text: `${data.inviter.user.name} invited you to join ${data.organization.name} as ${data.role}. Accept invitation: ${inviteUrl}`,
            html: `<p><strong>${safeInviterName}</strong> invited you to join <strong>${safeOrgName}</strong> with the <strong>${safeRole}</strong> role.</p><p><a href="${escapeHtml(inviteUrl)}">Review and accept invitation</a></p><p>If you did not expect this invitation, you can ignore this message.</p>`,
          },
          options.emailEnvOverrides,
        );

        options.onEmailDispatched?.({
          category: "staff_invitation",
          recipientEmail: data.email,
          actionUrl: inviteUrl,
          outcome,
        });
      },
    }),
    ...(options.includeNextCookies !== false ? [nextCookies()] : []),
  ];

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: Array.from(new Set([env.BETTER_AUTH_URL, appUrl])),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      requireEmailVerification: true,
      async sendResetPassword({ user, url, token }) {
        const correlationId = generateCorrelationId();
        const resetPageUrl = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
        const targetUrl = token ? resetPageUrl : url;
        const safeName = escapeHtml(user.name || "there");

        const outcome = await sendTransactionalEmail(
          {
            to: user.email,
            subject: "Reset your password",
            category: "password_reset",
            correlationId,
            text: `Hello ${user.name || "there"}, use the following link to reset your password: ${targetUrl}`,
            html: `<p>Hello ${safeName},</p><p>A password reset was requested for your account.</p><p><a href="${escapeHtml(targetUrl)}">Reset your password</a></p><p>If you did not request this change, ignore this email.</p>`,
          },
          options.emailEnvOverrides,
        );

        options.onEmailDispatched?.({
          category: "password_reset",
          recipientEmail: user.email,
          actionUrl: targetUrl,
          outcome,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      async sendVerificationEmail({ user, url }) {
        const correlationId = generateCorrelationId();
        const safeName = escapeHtml(user.name || "there");
        const verifyRedirectUrl = url.includes("callbackURL=")
          ? url
          : `${url}${url.includes("?") ? "&" : "?"}callbackURL=${encodeURIComponent("/onboarding")}`;

        const outcome = await sendTransactionalEmail(
          {
            to: user.email,
            subject: "Verify your email address",
            category: "email_verification",
            correlationId,
            text: `Hello ${user.name || "there"}, verify your email address by visiting: ${verifyRedirectUrl}`,
            html: `<p>Hello ${safeName},</p><p>Confirm your email address to activate your account:</p><p><a href="${escapeHtml(verifyRedirectUrl)}">Verify email address</a></p>`,
          },
          options.emailEnvOverrides,
        );

        options.onEmailDispatched?.({
          category: "email_verification",
          recipientEmail: user.email,
          actionUrl: verifyRedirectUrl,
          outcome,
        });
      },
    },
    databaseHooks: {
      user: {
        create: {
          async after(createdUser) {
            const emailParts = createdUser.email.split("@");
            await recordActivity(
              {
                organizationId: null,
                actorUserId: createdUser.id,
                action: "auth.user_registered",
                entityType: "user",
                entityId: createdUser.id,
                correlationId: generateCorrelationId(),
                metadata: {
                  emailDomain: emailParts[1]?.toLowerCase() ?? "unknown",
                },
              },
              db,
            );
          },
        },
      },
    },
    advanced: {
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: env.NODE_ENV === "production",
        path: "/",
      },
    },
    plugins,
  });
}

let cachedAuth: ReturnType<typeof createAuthInstance> | null = null;

export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = createAuthInstance({ includeNextCookies: true });
  }
  return cachedAuth;
}

export function __resetAuthSingletonForTests(): void {
  cachedAuth = null;
}

export type AuthInstance = ReturnType<typeof createAuthInstance>;
