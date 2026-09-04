# Deployment Runbook — Finaxis LOS on an office server + Tailscale

This guide gets the app running **24/7 on your office server** and reachable by
your team, including up to a few **remote users**, over **Tailscale** — with the
data staying physically on your machine.

- **Users:** in-office staff + up to ~4 remote users
- **Access:** Tailscale private network (free tier, ≤6 users)
- **Data:** SQLite file on the server (`server/data/app.db`) — never leaves your office
- **Cost:** ₹0/month (just the electricity for an always-on machine)

> The app runs as **one process on one port** in production — the Node server serves
> both the API and the built React UI. No Vite, no separate frontend server.

---

## Part A — One-time setup on the server (the 24/7 machine)

### 1. Install prerequisites
- **Node.js 24+** (the app uses Node's built-in SQLite — no compiler needed): https://nodejs.org
- **Git** (optional, if you clone) — or just copy the project folder onto the machine.

### 2. Copy the project onto the server
Copy the whole `Wc_LoanAndcaseManagement` folder to the server, e.g. `C:\Apps\FinaxisLOS`.
> The folder already contains `server/data/app.db` (with your demo data + admin login)
> and `server/.env` (with your generated secret). Keep both — that's your live data and config.

### 3. Install dependencies & build the UI
Open PowerShell in the project folder:
```powershell
npm run install:all      # installs root + server + client packages
npm run build            # builds the React UI into client/dist
```

### 4. Verify it runs
```powershell
npm start
```
You should see `Serving built frontend (production mode)`. Open `http://localhost:4000`
in a browser on the server and log in. Press `Ctrl+C` to stop, then continue to make it permanent.

### 5. Run it as an always-on Windows service
So it auto-starts on boot and restarts if it crashes. **Run PowerShell as Administrator**, then:
```powershell
cd C:\Apps\FinaxisLOS\server
npm run service:install
```
This installs a service named **FinaxisLOS** and starts it. Manage it later via:
- `services.msc` (GUI) → find "FinaxisLOS"
- To remove: `npm run service:uninstall` (from an admin terminal)

> **Alternative if node-windows gives trouble:** use **NSSM** (https://nssm.cc) —
> `nssm install FinaxisLOS "C:\Program Files\nodejs\node.exe" "C:\Apps\FinaxisLOS\server\src\index.js"`,
> set *Startup directory* to `...\server`. Or a Task Scheduler task "At startup" running `npm start`.

---

## Part B — Put it on Tailscale

### 1. Create a Tailscale account & install on the server
- Sign up at https://tailscale.com (use your Google Workspace / Microsoft / company email).
- Install Tailscale on the **server**, sign in. The server joins your private network ("tailnet").
- In the Tailscale admin console, note the server's Tailscale name (e.g. `los-server`) and its
  `100.x.y.z` address. Consider **disabling key expiry** for the server so it stays connected.

### 2. Enable MagicDNS (nice URLs)
In the Tailscale admin console → **DNS** → enable **MagicDNS**. Now the server is reachable at
`http://los-server:4000` from any device on your tailnet.

### 3. Add your users
- **In-office staff:** don't strictly need Tailscale — on the office LAN they can use
  `http://<server-LAN-ip>:4000` directly. (Reserve the server's IP in your router so it never changes.)
- **Remote users (≤4):** install the Tailscale app on their laptop/phone, sign in with your
  company email. They then open `http://los-server:4000` from anywhere. **Free** for up to 6 users.

> Only remote users consume Tailscale "user" seats. Keep it ≤6 to stay on the free plan.
> ⚠️ The free plan is branded "Personal" — confirm its terms allow your commercial use before rollout.

### 4. (Optional) One clean URL for everyone
If you'd rather everyone (office + remote) use the same address, have all users install Tailscale
and always use `http://los-server:4000`. Simpler for staff, but every user then needs a Tailscale seat.

---

## Part C — Security hardening (do before real data goes in)

1. **AUTH_SECRET** — already generated in `server/.env`. Keep this file private; never commit it.
   If you ever change it, everyone is logged out (tokens invalidate) — that's expected.
2. **Change the admin password** from the temporary one:
   ```powershell
   cd C:\Apps\FinaxisLOS\server
   npm run set-user -- info@finaxis.co.in "Finaxis Admin" Admin "YOUR-NEW-STRONG-PASSWORD"
   ```
3. **Add real staff accounts** the same way (one per person), e.g.:
   ```powershell
   npm run set-user -- ria@finaxis.co.in "Ria Shah" RM "herStrongPass"
   ```
   Roles: `Admin, CEO, BusinessHead, SalesHead, CreditHead, CreditManager, RM, CA, CreditAnalyst, Ops, Legal, RelationshipManager`.
4. **Delete the demo staff logins** you don't want later (real users only). The 16 demo users all use
   password `finaxis@123` — remove or repurpose them once your real team is set up.

---

## Part D — Backups (essential — this is your only copy)

Your system lives in two places — back **both** up daily to a **second location**
(another drive, a NAS, or OneDrive/Google Drive):
- `server/data/app.db` — all cases, clients, users, history
- `server/data/uploads/` — the actual uploaded document files

### Manual backup (anytime)
```powershell
npm run backup
```
Writes a consistent DB snapshot to `server/backups/app-<timestamp>.db` (keeps the latest 30)
**and** mirrors all attachments to `server/backups/uploads/`.

### Automate it daily (Windows Task Scheduler)
Run this once in an **admin** PowerShell (adjust the path):
```powershell
$action  = New-ScheduledTaskAction -Execute "npm" -Argument "run backup" -WorkingDirectory "C:\Apps\FinaxisLOS"
$trigger = New-ScheduledTaskTrigger -Daily -At 8pm
Register-ScheduledTask -TaskName "FinaxisLOS Backup" -Action $action -Trigger $trigger -RunLevel Highest
```
Then also copy `server/backups/` to your NAS/cloud drive periodically (or point the backup there:
`npm run backup -- "D:\Backups\FinaxisLOS"`).

### Restore
Stop the service, replace `server/data/app.db` with a backup file (rename it to `app.db`,
and delete any `app.db-wal` / `app.db-shm` next to it), copy `backups/uploads/` back to
`server/data/uploads/`, then start the service.

---

## Part E — Deploying updates later (without losing data)

When new features are ready:
1. Stop the service (or leave it — the build doesn't touch the DB).
2. Copy the updated `server/src` and `client/src` (or `git pull`).
3. `npm run install:all` (if dependencies changed) and `npm run build`.
4. Restart the service (`services.msc` → FinaxisLOS → Restart).

**Your data is safe** because:
- Production **never runs `npm run seed`** (that command is demo-only and wipes data).
- Schema changes ship as **migrations** that add to the existing DB without erasing it.

> Take a `npm run backup` before any update, just in case.

---

## Quick reference

| Task | Command (in project root unless noted) |
|---|---|
| Install everything | `npm run install:all` |
| Build UI | `npm run build` |
| Start (foreground) | `npm start` |
| Install as service | `cd server && npm run service:install` (admin) |
| Remove service | `cd server && npm run service:uninstall` (admin) |
| Backup now | `npm run backup` |
| Add / update a user | `cd server && npm run set-user -- <email> "<Name>" <Role> <password>` |

**Default app URL:** `http://los-server:4000` (Tailscale) or `http://<server-LAN-ip>:4000` (office).
**Admin login:** `info@finaxis.co.in` / `Finaxis@Admin2026` — **change this immediately** (Part C).
