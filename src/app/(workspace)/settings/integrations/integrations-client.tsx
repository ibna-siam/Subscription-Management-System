"use client";

import { Mail, MessageSquare, PlugZap, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import type {
  IntegrationProvider,
  OrganizationIntegrationConfig,
} from "@/db/schema";
import {
  detectTelegramChatIdAction,
  disconnectIntegrationAction,
  sendTestEmailIntegrationAction,
  sendTestTelegramIntegrationAction,
  testResendIntegrationAction,
  testTelegramIntegrationAction,
  upsertResendIntegrationAction,
  upsertTelegramIntegrationAction,
} from "@/modules/integrations/actions";

interface IntegrationCardData {
  provider: IntegrationProvider;
  status: string;
  isEnabled: boolean;
  isDemoSimulated: boolean;
  maskedSecret: string | null;
  hasWebhookSecret: boolean;
  config: OrganizationIntegrationConfig;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  lastTestError: string | null;
  lastDeliveredAt: string | null;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  return iso.slice(0, 19).replace("T", " ") + " UTC";
}

export function IntegrationsClient({
  organizationName,
  integrations,
  canManage,
  vaultConfigured,
}: {
  organizationName: string;
  integrations: IntegrationCardData[];
  canManage: boolean;
  vaultConfigured: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<{
    tone: "success" | "error" | "info";
    title: string;
    message: string;
  } | null>(null);

  const resend = integrations.find((i) => i.provider === "resend")!;
  const telegram = integrations.find((i) => i.provider === "telegram")!;

  // Resend form state
  const [resendApiKey, setResendApiKey] = useState("");
  const [senderEmail, setSenderEmail] = useState(resend.config.senderEmail ?? "");
  const [senderName, setSenderName] = useState(
    resend.config.senderName ?? organizationName,
  );
  const [replyToEmail, setReplyToEmail] = useState(
    resend.config.replyToEmail ?? "",
  );
  const [resendWebhookSecret, setResendWebhookSecret] = useState("");
  const [resendEnabled, setResendEnabled] = useState(
    resend.status === "not_connected" ? true : resend.isEnabled,
  );

  // Telegram form state
  const [botToken, setBotToken] = useState("");
  const [botUsername, setBotUsername] = useState(
    telegram.config.botUsername ?? "",
  );
  const [telegramWebhookSecret, setTelegramWebhookSecret] = useState("");
  const [telegramEnabled, setTelegramEnabled] = useState(
    telegram.status === "not_connected" ? true : telegram.isEnabled,
  );
  const [testEmailTo, setTestEmailTo] = useState("");
  const [testChatId, setTestChatId] = useState(
    telegram.config.lastTestChatId ?? "",
  );

  const [confirmDisconnect, setConfirmDisconnect] =
    useState<IntegrationProvider | null>(null);

  function handleSaveResend(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    startTransition(async () => {
      const res = await upsertResendIntegrationAction({
        apiKey: resendApiKey.trim() || undefined,
        senderEmail,
        senderName,
        replyToEmail: replyToEmail.trim() || undefined,
        webhookSecret: resendWebhookSecret.trim() || undefined,
        isEnabled: resendEnabled,
      });
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Could not save Resend integration",
          message: res.error.message,
        });
        return;
      }
      setResendApiKey("");
      setResendWebhookSecret("");
      setNotice({
        tone: "success",
        title: "Resend configuration saved",
        message: "Run Test Connection to verify authentication and domain status.",
      });
      router.refresh();
    });
  }

  function handleTestResend() {
    setNotice(null);
    startTransition(async () => {
      const res = await testResendIntegrationAction();
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Resend test failed",
          message: res.error.message,
        });
        return;
      }
      setNotice({
        tone: res.data.ok ? (res.data.simulated ? "info" : "success") : "error",
        title: res.data.simulated
          ? "Simulated Demo test"
          : res.data.ok
            ? "Resend verified"
            : "Resend verification failed",
        message: res.data.message,
      });
      router.refresh();
    });
  }

  function handleSaveTelegram(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    startTransition(async () => {
      const res = await upsertTelegramIntegrationAction({
        botToken: botToken.trim() || undefined,
        botUsername: botUsername.trim() || undefined,
        webhookSecret: telegramWebhookSecret.trim() || undefined,
        isEnabled: telegramEnabled,
      });
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Could not save Telegram integration",
          message: res.error.message,
        });
        return;
      }
      setBotToken("");
      setTelegramWebhookSecret("");
      setNotice({
        tone: "success",
        title: "Telegram configuration saved",
        message: "Run Test Connection to verify your bot identity via getMe.",
      });
      router.refresh();
    });
  }

  function handleTestTelegram() {
    setNotice(null);
    startTransition(async () => {
      const res = await testTelegramIntegrationAction();
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Telegram test failed",
          message: res.error.message,
        });
        return;
      }
      setNotice({
        tone: res.data.ok ? (res.data.simulated ? "info" : "success") : "error",
        title: res.data.simulated
          ? "Simulated Demo test"
          : res.data.ok
            ? "Telegram bot verified"
            : "Telegram verification failed",
        message: res.data.message,
      });
      router.refresh();
    });
  }

  function handleSendTestEmail() {
    if (!testEmailTo.trim()) {
      setNotice({
        tone: "error",
        title: "Recipient required",
        message: "Enter an authorized staff email address to send a test email.",
      });
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const res = await sendTestEmailIntegrationAction(testEmailTo.trim());
      if (!res.ok) {
        setNotice({ tone: "error", title: "Test email failed", message: res.error.message });
        return;
      }
      setNotice({
        tone: res.data.ok ? (res.data.simulated ? "info" : "success") : "error",
        title: res.data.ok ? "Test email sent" : "Test email failed",
        message: res.data.message,
      });
      router.refresh();
    });
  }

  function handleDetectChatId() {
    setNotice(null);
    startTransition(async () => {
      const res = await detectTelegramChatIdAction();
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Could not detect Chat ID",
          message: res.error.message,
        });
        return;
      }
      if (res.data.ok && res.data.chatId) {
        setTestChatId(res.data.chatId);
        setNotice({
          tone: "success",
          title: "Chat ID detected",
          message: res.data.message,
        });
      } else {
        setNotice({
          tone: "info",
          title: "No chat found yet",
          message: res.data.message,
        });
      }
    });
  }

  function handleSendTestTelegram() {
    if (!testChatId.trim()) {
      setNotice({
        tone: "error",
        title: "Chat ID required",
        message: "Enter an authorized staff Telegram chat ID to send a test message.",
      });
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const res = await sendTestTelegramIntegrationAction(testChatId.trim());
      if (!res.ok) {
        setNotice({ tone: "error", title: "Test message failed", message: res.error.message });
        return;
      }
      setNotice({
        tone: res.data.ok ? (res.data.simulated ? "info" : "success") : "error",
        title: res.data.ok ? "Test message delivered" : "Test message failed",
        message: res.data.message,
      });
      router.refresh();
    });
  }

  function handleDisconnect(provider: IntegrationProvider) {
    setNotice(null);
    startTransition(async () => {
      const res = await disconnectIntegrationAction(provider);
      setConfirmDisconnect(null);
      if (!res.ok) {
        setNotice({
          tone: "error",
          title: "Disconnect failed",
          message: res.error.message,
        });
        return;
      }
      setNotice({
        tone: "success",
        title: "Integration disconnected",
        message: `Stored ${provider} credentials were cleared for this organization.`,
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">
            Integrations (BYOK)
          </h1>
          <p
            className="m-0 mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Configure organization-owned API keys for {organizationName}.
            Credentials are encrypted with AES-256-GCM and never shared across
            tenants.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/notifications/settings" className="btn-secondary text-sm">
            Notification preferences
          </Link>
          <Link href="/notifications" className="btn-secondary text-sm">
            Delivery history
          </Link>
        </div>
      </div>

      {!vaultConfigured ? (
        <AlertBanner tone="warning" title="Credential encryption key missing">
          Set <code className="font-mono text-xs">RESOURCE_ENCRYPTION_KEY</code>{" "}
          (32-byte key) in the server environment before saving organization API
          credentials.
        </AlertBanner>
      ) : null}

      {notice ? (
        <AlertBanner tone={notice.tone} title={notice.title}>
          {notice.message}
        </AlertBanner>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Resend Email Card */}
        <section className="surface-card flex flex-col justify-between p-6 space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: "var(--accent-blue-soft)",
                    color: "var(--accent-blue)",
                  }}
                >
                  <Mail className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="m-0 text-base font-bold">Resend Email API</h2>
                  <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
                    Internal admin &amp; staff email alerts (customer messaging disabled)
                  </p>
                </div>
              </div>
              <StatusBadge status={resend.status} />
            </div>

            {resend.isDemoSimulated ? (
              <AlertBanner tone="info" title="Demo simulated integration">
                Connection tests are simulated locally and never call Resend.
              </AlertBanner>
            ) : null}

            <dl
              className="surface-card-soft m-0 grid grid-cols-2 gap-2 p-3 text-xs"
            >
              <dt style={{ color: "var(--text-muted)" }}>Masked API key</dt>
              <dd className="m-0 text-right font-mono font-semibold">
                {resend.maskedSecret ?? "Not stored"}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Last test</dt>
              <dd className="m-0 text-right font-mono tabular-nums">
                {formatTimestamp(resend.lastTestedAt)}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Last delivery</dt>
              <dd className="m-0 text-right font-mono tabular-nums">
                {formatTimestamp(resend.lastDeliveredAt)}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Key scope</dt>
              <dd className="m-0 text-right font-semibold">
                {resend.config.apiKeyMode === "send_only"
                  ? "Send-only"
                  : resend.config.apiKeyMode === "full_access"
                    ? "Full access"
                    : "Unverified"}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Domain verified</dt>
              <dd className="m-0 text-right font-semibold">
                {resend.config.apiKeyMode === "send_only"
                  ? "Not checked (send-only)"
                  : resend.config.domainVerified
                    ? "Yes"
                    : "Unverified"}
              </dd>
            </dl>

            {resend.lastTestError ? (
              <p
                className="m-0 text-xs font-medium"
                style={{ color: "var(--status-danger-fg)" }}
              >
                Last error: {resend.lastTestError}
              </p>
            ) : null}

            {canManage ? (
              <form onSubmit={handleSaveResend} className="space-y-3">
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Resend API Key {resend.maskedSecret ? "(leave blank to keep)" : "*"}
                  <input
                    type="password"
                    autoComplete="off"
                    value={resendApiKey}
                    onChange={(e) => setResendApiKey(e.target.value)}
                    required={!resend.maskedSecret && !resend.isDemoSimulated}
                    disabled={!vaultConfigured}
                    className="field-input font-mono text-xs"
                    placeholder="re_..."
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Sender email address *
                    <input
                      type="email"
                      required
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      className="field-input text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Sender display name *
                    <input
                      required
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      className="field-input text-xs"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Reply-To email (optional)
                    <input
                      type="email"
                      value={replyToEmail}
                      onChange={(e) => setReplyToEmail(e.target.value)}
                      className="field-input text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Webhook secret {resend.hasWebhookSecret ? "(stored)" : "(optional)"}
                    <input
                      type="password"
                      autoComplete="off"
                      value={resendWebhookSecret}
                      onChange={(e) => setResendWebhookSecret(e.target.value)}
                      disabled={!vaultConfigured}
                      className="field-input font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={resendEnabled}
                    onChange={(e) => setResendEnabled(e.target.checked)}
                  />
                  Enable Resend delivery for this organization
                </label>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={isPending || !vaultConfigured}
                    className="btn-primary text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {resend.status === "not_connected"
                      ? "Connect Resend"
                      : "Update configuration"}
                  </button>
                  <button
                    type="button"
                    disabled={isPending || resend.status === "not_connected"}
                    onClick={handleTestResend}
                    className="btn-secondary text-xs"
                  >
                    <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    Verify API
                  </button>
                  {resend.status !== "not_connected" ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setConfirmDisconnect("resend")}
                      className="btn-danger text-xs"
                    >
                      Disconnect
                    </button>
                  ) : null}
                </div>
                {resend.status !== "not_connected" ? (
                  <div className="surface-card-soft flex flex-wrap items-center gap-2 p-3">
                    <input
                      type="email"
                      value={testEmailTo}
                      onChange={(e) => setTestEmailTo(e.target.value)}
                      placeholder="Staff email for test delivery"
                      aria-label="Staff email for test delivery"
                      className="field-input flex-1 text-xs"
                      style={{ minBlockSize: "2.125rem" }}
                    />
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={handleSendTestEmail}
                      className="btn-secondary min-h-8 px-3 py-1 text-xs"
                    >
                      Send test email
                    </button>
                  </div>
                ) : null}
              </form>
            ) : null}
          </div>
        </section>

        {/* Telegram Bot Card */}
        <section className="surface-card flex flex-col justify-between p-6 space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="m-0 text-base font-bold">Telegram Bot API</h2>
                  <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
                    Internal admin &amp; staff Telegram alerts (customer messaging disabled)
                  </p>
                </div>
              </div>
              <StatusBadge status={telegram.status} />
            </div>

            {telegram.isDemoSimulated ? (
              <AlertBanner tone="info" title="Demo simulated integration">
                Connection tests are simulated locally and never call Telegram.
              </AlertBanner>
            ) : null}

            <dl
              className="surface-card-soft m-0 grid grid-cols-2 gap-2 p-3 text-xs"
            >
              <dt style={{ color: "var(--text-muted)" }}>Masked bot token</dt>
              <dd className="m-0 text-right font-mono font-semibold">
                {telegram.maskedSecret ?? "Not stored"}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Verified bot</dt>
              <dd className="m-0 text-right font-mono">
                {telegram.config.botUsername
                  ? `@${telegram.config.botUsername}`
                  : "Unverified"}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Webhook secret</dt>
              <dd className="m-0 text-right font-semibold">
                {telegram.hasWebhookSecret ? "Configured" : "None"}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Last test</dt>
              <dd className="m-0 text-right font-mono tabular-nums">
                {formatTimestamp(telegram.lastTestedAt)}
              </dd>
              <dt style={{ color: "var(--text-muted)" }}>Last delivery</dt>
              <dd className="m-0 text-right font-mono tabular-nums">
                {formatTimestamp(telegram.lastDeliveredAt)}
              </dd>
            </dl>

            {telegram.lastTestError ? (
              <p
                className="m-0 text-xs font-medium"
                style={{ color: "var(--status-danger-fg)" }}
              >
                Last error: {telegram.lastTestError}
              </p>
            ) : null}

            {canManage ? (
              <form onSubmit={handleSaveTelegram} className="space-y-3">
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Telegram Bot Token {telegram.maskedSecret ? "(leave blank to keep)" : "*"}
                  <input
                    type="password"
                    autoComplete="off"
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    required={!telegram.maskedSecret && !telegram.isDemoSimulated}
                    disabled={!vaultConfigured}
                    className="field-input font-mono text-xs"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Bot username (optional)
                    <input
                      value={botUsername}
                      onChange={(e) => setBotUsername(e.target.value)}
                      placeholder="MySubBot"
                      className="field-input text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Webhook secret {telegram.hasWebhookSecret ? "(stored)" : "(auto if blank)"}
                    <input
                      type="password"
                      autoComplete="off"
                      value={telegramWebhookSecret}
                      onChange={(e) => setTelegramWebhookSecret(e.target.value)}
                      disabled={!vaultConfigured}
                      className="field-input font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={telegramEnabled}
                    onChange={(e) => setTelegramEnabled(e.target.checked)}
                  />
                  Enable Telegram delivery for this organization
                </label>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={isPending || !vaultConfigured}
                    className="btn-primary text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {telegram.status === "not_connected"
                      ? "Connect bot"
                      : "Update configuration"}
                  </button>
                  <button
                    type="button"
                    disabled={isPending || telegram.status === "not_connected"}
                    onClick={handleTestTelegram}
                    className="btn-secondary text-xs"
                  >
                    <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    Verify bot
                  </button>
                  {telegram.status !== "not_connected" ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setConfirmDisconnect("telegram")}
                      className="btn-danger text-xs"
                    >
                      Disconnect
                    </button>
                  ) : null}
                </div>
                {telegram.status !== "not_connected" ? (
                  <div className="surface-card-soft space-y-2 p-3">
                    {telegram.config.botUsername ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span style={{ color: "var(--text-secondary)" }}>
                          Press <strong>Start</strong> in Telegram before testing.
                        </span>
                        <a
                          href={`https://t.me/${encodeURIComponent(telegram.config.botUsername)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold hover:underline"
                          style={{ color: "var(--accent-blue)" }}
                        >
                          Open @{telegram.config.botUsername}
                        </a>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={testChatId}
                        onChange={(e) => setTestChatId(e.target.value)}
                        placeholder="Numeric staff Chat ID"
                        aria-label="Staff Telegram chat ID for test message"
                        className="field-input flex-1 font-mono text-xs"
                        style={{ minBlockSize: "2.125rem" }}
                      />
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={handleDetectChatId}
                        className="btn-secondary min-h-8 px-3 py-1 text-xs"
                      >
                        Detect Chat ID
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={handleSendTestTelegram}
                        className="btn-secondary min-h-8 px-3 py-1 text-xs"
                      >
                        Send test message
                      </button>
                    </div>
                  </div>
                ) : null}
              </form>
            ) : null}
          </div>
        </section>
      </div>

      {confirmDisconnect ? (
        <div
          role="dialog"
          aria-modal="true"
          className="surface-card flex flex-wrap items-center justify-between gap-4 p-4"
          style={{
            borderColor: "var(--status-danger-fg)",
            backgroundColor: "var(--status-danger-bg)",
          }}
        >
          <p
            className="m-0 text-sm font-medium"
            style={{ color: "var(--status-danger-fg)" }}
          >
            Disconnect <strong>{confirmDisconnect}</strong> and wipe its stored
            encrypted credentials for {organizationName}?
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmDisconnect(null)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleDisconnect(confirmDisconnect)}
              className="btn-danger text-xs"
            >
              Confirm disconnect
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
