import { ArrowLeftRight, ShieldCheck, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/ui/brand-mark";

const HIGHLIGHTS = [
  {
    icon: RefreshCw,
    title: "7-state renewal engine",
    detail: "Track active terms, grace periods, renewals, and expiry reminders cleanly.",
  },
  {
    icon: ArrowLeftRight,
    title: "Multi-currency FX ledger",
    detail: "Exact minor-unit storage with immutable exchange rate snapshots.",
  },
  {
    icon: ShieldCheck,
    title: "Isolated tenant security",
    detail: "Five-role RBAC backed by server verification and PostgreSQL RLS.",
  },
] as const;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh flex flex-col lg:grid lg:grid-cols-12">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Left Brand Showcase (desktop) */}
      <aside
        className="relative hidden flex-col justify-between overflow-hidden p-10 lg:col-span-5 lg:flex xl:p-14"
        style={{
          background:
            "linear-gradient(160deg, #e0effc 0%, #f1f7fd 48%, #dff2f0 100%)",
          borderRight: "1px solid var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-3">
          <BrandMark size={38} />
          <div>
            <p
              className="m-0 text-base font-bold tracking-tight"
              style={{ color: "var(--text-primary)" }}
            >
              Subscription Ledger
            </p>
            <p
              className="m-0 text-xs font-medium"
              style={{ color: "var(--text-muted)" }}
            >
              Recurring operations platform
            </p>
          </div>
        </div>

        <div className="my-auto max-w-md space-y-8 py-12">
          <div className="space-y-3">
            <h2
              className="m-0 text-3xl font-bold leading-tight tracking-tight"
              style={{ color: "var(--text-primary)" }}
            >
              Calm control over every subscription renewal.
            </h2>
            <p
              className="m-0 text-sm leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              Manage customers, multi-currency sales, partial payments, renewal
              queues, and email or Telegram reminders from one structured workspace.
            </p>
          </div>

          <ul className="m-0 list-none space-y-4 p-0" role="list">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-2xl p-4"
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.78)",
                    border: "1px solid rgba(220, 231, 243, 0.9)",
                    boxShadow: "var(--surface-shadow-sm)",
                  }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: "var(--accent-blue-soft)",
                      color: "var(--accent-blue)",
                    }}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p
                      className="m-0 text-sm font-semibold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {item.title}
                    </p>
                    <p
                      className="m-0 mt-0.5 text-xs leading-relaxed"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {item.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
          Subscription Ledger: Multi-tenant operations &amp; financial governance
        </p>
      </aside>

      {/* Right Auth Form Viewport */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7"
      >
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-3 lg:hidden">
            <BrandMark size={34} />
            <div>
              <p
                className="m-0 text-base font-bold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                Subscription Ledger
              </p>
              <p
                className="m-0 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Recurring operations platform
              </p>
            </div>
          </div>

          <div className="surface-card p-6 sm:p-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
