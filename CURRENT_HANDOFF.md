# Current Handoff

**Last Updated:** 2027-01-01  
**Current State:** **Live on Vercel & Neon Production `main`!**

---

## 1. Live URLs & Verified Infrastructure

- **Production URL:** `https://subscription-management-system-virid.vercel.app`
- **GitHub Repo:** `https://github.com/ibna-siam/Subscription-Management-System.git` (`main`)
- **Vercel Project:** `subscription-management-system` (`prj_2rLRlrYcrS8tmexiEao5yTHeoyMY`, team `Siam's Project`)
  - Initial production deploy `dpl_8GNfE9UxAeJhhn4f5WvBPHzUvwfS`: **`READY`**
  - Env-applied redeploy `dpl_6kp92518juZLPSXcWUXhJYST5MBz`: **`INITIALIZING` / building**
- **Neon `main` (`br-billowing-firefly-brji0qnw`):** **`29` tables / `22` RLS tables / `22` policies** (`0000`–`0003` + RLS, zero demo user seeded).
- **Neon `staging` (`br-shiny-boat-br5t169v`):** **`29` tables / `22` RLS tables / `22` policies** (demo login: `demo@staging.local` / `Demo@123456`).

---

## 2. Final Manual Steps in Vercel Dashboard

1. Add `RESEND_API_KEY` and `EMAIL_FROM` from `.env.local` into **Vercel -> Project Settings -> Environment Variables (Production)** and redeploy.
2. Optionally add `RESEND_WEBHOOK_SECRET` (after creating webhook at `https://subscription-management-system-virid.vercel.app/api/webhooks/resend`).
3. Optionally add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`.
4. Verify live endpoints:
   - `GET https://subscription-management-system-virid.vercel.app/api/health` -> `200`
   - `GET https://subscription-management-system-virid.vercel.app/preview` -> `404`
