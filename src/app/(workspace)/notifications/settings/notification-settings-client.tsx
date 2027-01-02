"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { updateNotificationSettingsBulkAction } from "@/modules/notifications/actions";

export interface NotificationSettingRow {
  eventType: string;
  label: string;
  isEnabled: boolean;
  offsetDays: number | null;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  staffAlertEmail: string;
  staffTelegramChatId: string;
}

function serializeRows(rows: NotificationSettingRow[]): string {
  return JSON.stringify(
    rows.map((r) => ({
      eventType: r.eventType,
      isEnabled: r.isEnabled,
      offsetDays: r.offsetDays,
      emailEnabled: r.emailEnabled,
      telegramEnabled: r.telegramEnabled,
      staffAlertEmail: r.staffAlertEmail.trim().toLowerCase(),
      staffTelegramChatId: r.staffTelegramChatId.trim(),
    })),
  );
}

export function NotificationSettingsClient({
  organizationId,
  canEdit,
  rows,
}: {
  organizationId: string;
  canEdit: boolean;
  rows: NotificationSettingRow[];
}) {
  const router = useRouter();
  const [savedSnapshot, setSavedSnapshot] = useState<NotificationSettingRow[]>(rows);
  const [state, setState] = useState<NotificationSettingRow[]>(rows);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const savedKey = useMemo(() => serializeRows(savedSnapshot), [savedSnapshot]);
  const currentKey = useMemo(() => serializeRows(state), [state]);
  const isDirty = savedKey !== currentKey;

  const modifiedCount = useMemo(() => {
    const byType = new Map(savedSnapshot.map((r) => [r.eventType, r]));
    return state.filter((row) => {
      const orig = byType.get(row.eventType);
      if (!orig) return true;
      return (
        orig.isEnabled !== row.isEnabled ||
        orig.offsetDays !== row.offsetDays ||
        orig.emailEnabled !== row.emailEnabled ||
        orig.telegramEnabled !== row.telegramEnabled ||
        orig.staffAlertEmail.trim().toLowerCase() !==
          row.staffAlertEmail.trim().toLowerCase() ||
        orig.staffTelegramChatId.trim() !== row.staffTelegramChatId.trim()
      );
    }).length;
  }, [savedSnapshot, state]);

  useEffect(() => {
    if (!isDirty) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  function updateRow(
    eventType: string,
    patch: Partial<NotificationSettingRow>,
  ) {
    setState((prev) =>
      prev.map((r) => (r.eventType === eventType ? { ...r, ...patch } : r)),
    );
  }

  function handleReset() {
    setState(savedSnapshot);
    setFeedback(null);
  }

  function handleSaveAll() {
    if (!isDirty || !canEdit) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateNotificationSettingsBulkAction({
        expectedOrganizationId: organizationId,
        items: state.map((row) => ({
          eventType: row.eventType,
          isEnabled: row.isEnabled,
          offsetDays: row.offsetDays,
          emailEnabled: row.emailEnabled,
          telegramEnabled: row.telegramEnabled,
          staffAlertEmail: row.staffAlertEmail.trim(),
          staffTelegramChatId: row.staffTelegramChatId.trim(),
        })),
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Could not save preferences",
          detail: res.error.message,
        });
        return;
      }
      setSavedSnapshot(state);
      setFeedback({
        tone: "success",
        title: `Saved ${res.data.count} notification preference(s)`,
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {canEdit ? (
        <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            {isDirty
              ? `${modifiedCount} unsaved change(s)`
              : "All preferences saved"}
          </div>
          <div className="flex items-center gap-2">
            {isDirty ? (
              <button
                type="button"
                disabled={isPending}
                onClick={handleReset}
                className="btn-secondary min-h-8 px-3 py-1 text-xs"
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              disabled={!isDirty || isPending}
              onClick={handleSaveAll}
              className="btn-primary min-h-8 px-4 py-1 text-xs"
            >
              {isPending ? "Saving..." : "Save preferences"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Desktop Matrix */}
      <div
        className="table-scroll-region hidden md:block"
        tabIndex={0}
        role="region"
        aria-label="Notification event settings"
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Event</th>
              <th scope="col">Enabled</th>
              <th scope="col">Email</th>
              <th scope="col">Admin alert email</th>
              <th scope="col">Telegram</th>
              <th scope="col">Admin Telegram chat ID</th>
            </tr>
          </thead>
          <tbody>
            {state.map((row) => (
              <tr key={row.eventType}>
                <th scope="row" className="font-normal">
                  <span className="block text-sm font-semibold">{row.label}</span>
                  <span
                    className="font-mono text-xs"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {row.eventType}
                  </span>
                </th>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Enable ${row.label}`}
                    disabled={!canEdit || isPending}
                    checked={row.isEnabled}
                    onChange={(e) =>
                      updateRow(row.eventType, { isEnabled: e.target.checked })
                    }
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Enable email for ${row.label}`}
                    disabled={!canEdit || isPending || !row.isEnabled}
                    checked={row.emailEnabled}
                    onChange={(e) =>
                      updateRow(row.eventType, { emailEnabled: e.target.checked })
                    }
                  />
                </td>
                <td>
                  <input
                    type="email"
                    aria-label={`Admin alert email for ${row.label}`}
                    disabled={!canEdit || isPending || !row.isEnabled || !row.emailEnabled}
                    placeholder="admin@company.com"
                    value={row.staffAlertEmail}
                    onChange={(e) =>
                      updateRow(row.eventType, { staffAlertEmail: e.target.value })
                    }
                    className="field-input min-w-44 text-xs"
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Enable Telegram for ${row.label}`}
                    disabled={!canEdit || isPending || !row.isEnabled}
                    checked={row.telegramEnabled}
                    onChange={(e) =>
                      updateRow(row.eventType, {
                        telegramEnabled: e.target.checked,
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    type="text"
                    aria-label={`Admin Telegram chat ID for ${row.label}`}
                    disabled={!canEdit || isPending || !row.isEnabled || !row.telegramEnabled}
                    placeholder="-100123456789"
                    value={row.staffTelegramChatId}
                    onChange={(e) =>
                      updateRow(row.eventType, {
                        staffTelegramChatId: e.target.value,
                      })
                    }
                    className="field-input min-w-36 font-mono text-xs"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {state.map((row) => (
          <div key={row.eventType} className="surface-card space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{row.label}</div>
                <div
                  className="font-mono text-[11px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {row.eventType}
                </div>
              </div>
              <label className="flex items-center gap-1.5 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canEdit || isPending}
                  checked={row.isEnabled}
                  onChange={(e) =>
                    updateRow(row.eventType, { isEnabled: e.target.checked })
                  }
                />
                Enabled
              </label>
            </div>

            <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canEdit || isPending || !row.isEnabled}
                  checked={row.emailEnabled}
                  onChange={(e) =>
                    updateRow(row.eventType, { emailEnabled: e.target.checked })
                  }
                />
                Email alert
              </label>
              <input
                type="email"
                aria-label={`Admin alert email for ${row.label}`}
                disabled={!canEdit || isPending || !row.isEnabled || !row.emailEnabled}
                placeholder="admin@company.com"
                value={row.staffAlertEmail}
                onChange={(e) =>
                  updateRow(row.eventType, { staffAlertEmail: e.target.value })
                }
                className="field-input w-full text-xs"
              />
            </div>

            <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canEdit || isPending || !row.isEnabled}
                  checked={row.telegramEnabled}
                  onChange={(e) =>
                    updateRow(row.eventType, {
                      telegramEnabled: e.target.checked,
                    })
                  }
                />
                Telegram alert
              </label>
              <input
                type="text"
                aria-label={`Admin Telegram chat ID for ${row.label}`}
                disabled={!canEdit || isPending || !row.isEnabled || !row.telegramEnabled}
                placeholder="-100123456789"
                value={row.staffTelegramChatId}
                onChange={(e) =>
                  updateRow(row.eventType, {
                    staffTelegramChatId: e.target.value,
                  })
                }
                className="field-input w-full font-mono text-xs"
              />
            </div>
          </div>
        ))}
      </div>

      {canEdit && state.length > 0 ? (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {isDirty ? (
            <button
              type="button"
              disabled={isPending}
              onClick={handleReset}
              className="btn-secondary min-h-9 px-4 text-xs"
            >
              Reset changes
            </button>
          ) : null}
          <button
            type="button"
            disabled={!isDirty || isPending}
            onClick={handleSaveAll}
            className="btn-primary min-h-9 px-5 text-xs"
          >
            {isPending ? "Saving..." : "Save preferences"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
