"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { updateNotificationSettingAction } from "@/modules/notifications/actions";

export interface NotificationSettingRow {
  eventType: string;
  label: string;
  isEnabled: boolean;
  offsetDays: number | null;
  emailEnabled: boolean;
  telegramEnabled: boolean;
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
  const [state, setState] = useState(rows);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function updateRow(
    eventType: string,
    patch: Partial<NotificationSettingRow>,
  ) {
    setState((prev) =>
      prev.map((r) => (r.eventType === eventType ? { ...r, ...patch } : r)),
    );
  }

  function saveRow(row: NotificationSettingRow) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateNotificationSettingAction({
        expectedOrganizationId: organizationId,
        eventType: row.eventType,
        isEnabled: row.isEnabled,
        offsetDays: row.offsetDays,
        emailEnabled: row.emailEnabled,
        telegramEnabled: row.telegramEnabled,
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Save failed",
          detail: res.error.message,
        });
        return;
      }
      setFeedback({ tone: "success", title: `Saved ${row.label}` });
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

      <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Notification event settings">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Event</th>
              <th scope="col">Enabled</th>
              <th scope="col">Email</th>
              <th scope="col">Telegram</th>
              {canEdit ? <th scope="col">Action</th> : null}
            </tr>
          </thead>
          <tbody>
            {state.map((row) => (
              <tr key={row.eventType}>
                <th scope="row" className="font-normal">
                  <span className="block font-semibold text-sm">{row.label}</span>
                  <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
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
                    disabled={!canEdit || isPending}
                    checked={row.emailEnabled}
                    onChange={(e) =>
                      updateRow(row.eventType, { emailEnabled: e.target.checked })
                    }
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Enable Telegram for ${row.label}`}
                    disabled={!canEdit || isPending}
                    checked={row.telegramEnabled}
                    onChange={(e) =>
                      updateRow(row.eventType, {
                        telegramEnabled: e.target.checked,
                      })
                    }
                  />
                </td>
                {canEdit ? (
                  <td>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => saveRow(row)}
                      className="btn-secondary min-h-8 px-3 py-1 text-xs"
                    >
                      Save
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
