# Deployment Runbook — Finaxis LOS on an office server + Tailscale

This guide gets the app running **24/7 on your office server** and reachable by
your team, including up to a few **remote users**, over **Tailscale** — with the
data staying physically on your machine.

- **Users:** in-office staff + up to ~4 remote users
- **Access:** Tailscale private network (free tier, ≤6 users)
- **Data:** SQLite file + uploaded documents on the server, under one `DATA_DIR` folder
  (see Part D) — never leaves your office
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
- `Start-Service` / `Stop-Service` / `Restart-Service finaxislos.exe` from an **admin** PowerShell
- To remove: `npm run service:uninstall` (from an admin terminal)

> ✅ **Already installed on the current machine** (18 Dec 2026): LocalSystem, start mode
> **Automatic**, binary and logs in `server\src\daemon\` (gitignored). Crash recovery is tested —
> killing the worker brought it back in about 4 seconds.
>
> Two consequences worth knowing:
> - It runs as **LocalSystem**, so a normal terminal **cannot** stop it. That's deliberate: nobody
>   can close a window and take the app down (which is exactly what happened on 18 Dec, while
>   Tailscale Funnel kept serving the dead port to staff and clients).
> - **`npm start` will now fail** with `EADDRINUSE` — the service already holds port 4000. Run
>   `Stop-Service finaxislos.exe` first if you need the foreground process.
> - **After any server-side code change, restart the service** — it does not pick up edits by itself.
>   (`client/src` changes still need `npm run build` as well.)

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

### 4. One URL for everyone — and no custom domain (decided)

This deployment uses **Tailscale only**. Tailscale **Funnel** publishes the app on its own HTTPS
name, which is what everyone — staff and clients opening an upload link — actually uses:

```
https://finaxis-los.tail4e8503.ts.net   ->  http://127.0.0.1:4000
```

Check it with `tailscale funnel status`. Set the same value as `APP_URL` in `server/.env` so alert
emails, client upload links and partner links all point at a URL that works from outside.

> **Why no custom domain:** Funnel only serves `*.ts.net` names. A `los.finaxis.co.in` address
> would mean replacing Funnel with Cloudflare Tunnel, and Cloudflare takes over the **whole DNS
> zone** — moving the live Microsoft 365 email records (MX/SPF/DKIM/autodiscover) in the process.
> The `.ts.net` URL already has valid TLS and public access, so nothing is blocked by not having
> one. If a branded URL is ever wanted, buy a **separate** zone (e.g. `finaxislos.in`) so
> `finaxis.co.in` email DNS is never touched.

⚠️ Funnel makes the login page reachable from the public internet. The login rate-limiting in
`server/.env` (`LOGIN_*`) is what stands in front of it — keep it on.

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

## Part D — Where the data lives

Everything that matters sits under **one data folder**: the database and the uploaded documents.

```
<DATA_DIR>/app.db        all cases, clients, users, history
<DATA_DIR>/uploads/      the actual document files (UUID names)
```

By default `DATA_DIR` is `server/data`, i.e. inside the code folder. **Move it out** — set
`DATA_DIR` in `server/.env` so deploying a new version only ever copies code, and no folder copy
can drag client documents along with it.

> ✅ **Done on this machine (18 Dec 2026):** `DATA_DIR=C:/FinAxisLOS/data`. The move took 0.0s
> (same-volume rename), all 70 attachments and the database arrived intact, and `server\data\`
> no longer exists. Verified afterwards by downloading a real 78.9 MB attachment through the API
> and comparing it byte-for-byte with the file on disk.
>
> ⚠️ **Do not use `C:\FinAxisData`** — that is the team's own manual document folder, and it
> already contains an `Uploads\` directory. Windows paths are case-insensitive, so the app would
> adopt those files as its own attachment store, count them in the storage indicator and sweep
> them into the backup mirror.

```powershell
# one-time move, with the app STOPPED (run as Administrator)
Stop-Service finaxislos.exe
New-Item -ItemType Directory C:\FinAxisLOS -Force
Move-Item C:\Apps\FinaxisLOS\server\data C:\FinAxisLOS\data   # the folder itself, not its contents
# then add  DATA_DIR=C:/FinAxisLOS/data  to server\.env
Start-Service finaxislos.exe
```

On the same drive that `Move-Item` is a rename — instant, whatever the folder's size. Afterwards
open any case and download an existing attachment to confirm the files resolve. The service runs
as **LocalSystem**, which inherits FullControl on folders created under `C:\` — check with
`(Get-Acl C:\FinAxisLOS\data).Access` if uploads start failing.

> The server **refuses to start** if `DATA_DIR` is missing or unwritable, rather than coming up
> with an empty uploads folder that looks like the documents have vanished.

⚠️ **`DATA_DIR` must be a local disk.** SQLite over a network share (NAS/SMB) or inside a synced
folder (OneDrive, Dropbox, Google Drive) corrupts WAL databases. A NAS is a **backup target** —
that's `BACKUP_DIR`, below. Equally, never switch on OneDrive's "Back up this PC's folders" for a
drive holding `DATA_DIR`: it would upload every client document to the cloud.

---

## Part E — Backups (essential — this is your only copy)

### Manual backup (anytime)
```powershell
npm run backup
```
- Writes a consistent DB snapshot (`app-<timestamp>.db`, keeps the latest 30) — safe while the app
  is running.
- **Mirrors** the attachments to `<target>/uploads/`. Uploads are written once and never changed,
  so the mirror is **incremental**: the first run copies everything, every later run copies only
  that day's new files. It prints `Attachments mirrored: N new, M total`.
- Exits **non-zero** if the target is unreachable, so a failed nightly task shows as FAILED instead
  of quietly "succeeding" every night while backing up nothing.

### Send it to the NAS
Set `BACKUP_DIR` in `server/.env` (e.g. `BACKUP_DIR=\\NAS\finaxis-backups`), or pass a path:
`npm run backup -- "D:\Backups\FinaxisLOS"`. Seed the first full copy over **wired ethernet** —
after that each run is only the delta.

> ✅ **Currently `BACKUP_DIR=C:/FinAxisLOS/backups`** (moved out of the code folder on
> 18 Dec 2026 — 182 files, same-volume rename, 0.0s). That is still the **same physical disk as
> the live data**, so it protects against mistakes and corruption but **not** against losing the
> drive or the machine. Repointing this one line at the NAS is what completes the backup story.
>
> The incremental mirror was confirmed on real data right after the move: the next run reported
> `Attachments mirrored: 0 new, 70 total` — nothing re-copied.

### Automate it daily (Windows Task Scheduler)
Run once in an **admin** PowerShell (adjust the path):
```powershell
$action  = New-ScheduledTaskAction -Execute "npm" -Argument "run backup" -WorkingDirectory "C:\Apps\FinaxisLOS"
$trigger = New-ScheduledTaskTrigger -Daily -At 8pm
Register-ScheduledTask -TaskName "FinaxisLOS Backup" -Action $action -Trigger $trigger -RunLevel Highest
```
Check the task's **Last Run Result** occasionally — `0x0` is success, anything else means the
backup did not happen.

### Restore — and actually rehearse it
A backup you have never restored is not a backup. Do this once, into a scratch folder:
```powershell
# 1. make a scratch data folder
New-Item -ItemType Directory C:\Temp\restore-test\uploads -Force
# 2. copy a snapshot in as app.db (NOT the -wal / -shm files)
Copy-Item \\NAS\finaxis-backups\app-2026-12-17T20-00-00-123.db C:\Temp\restore-test\app.db
Copy-Item \\NAS\finaxis-backups\uploads\* C:\Temp\restore-test\uploads\
# 3. start a throwaway copy against it on another port
cd C:\Apps\FinaxisLOS\server
$env:DATA_DIR="C:\Temp\restore-test"; $env:PORT="4001"; npm start
```
Log in at `http://localhost:4001`, open a case, download a document. If that works, the backup is
real. Press Ctrl+C, delete the scratch folder, and **unset the variables** (close that terminal).

For a true restore: stop the service, replace `<DATA_DIR>\app.db` with the snapshot (renamed to
`app.db`, deleting any `app.db-wal` / `app.db-shm` beside it), copy the mirrored `uploads/` back,
start the service.

### Low-disk warning
Admin users get a 🔔 alert when the data volume drops below `DISK_WARN_GB` free (default 20 GB),
once a day while it lasts. Attachments are the only thing here that grows without bound, and a full
disk stops uploads **and** database writes.

---

## Part F — Deploying updates later (without losing data)

When new features are ready:
1. Stop the service (or leave it — the build doesn't touch the DB).
2. Copy the updated `server/src` and `client/src` (or `git pull`).
3. `npm run install:all` (if dependencies changed) and `npm run build`.
4. Restart the service (`services.msc` → FinaxisLOS → Restart).

**Your data is safe** because:
- Production **never runs `npm run seed`** (that command is demo-only and wipes data).
- Schema changes ship as **migrations** that add to the existing DB without erasing it.
- With `DATA_DIR` set outside the project (Part D), an update copies **code only** — the database
  and the documents are not in the folder being replaced.

> Take a `npm run backup` before any update, just in case.

---

## Part G — Archiving documents off an old case

When the data folder grows uncomfortable, retire the **bytes** of long-closed cases without losing
the record of them. The case, its history and its Document Register all stay in the database — only
the files move.

For a case closed more than ~12 months:
1. Open the case → **Documents** → **⬇ Download all** (a ZIP of every attachment).
2. Save it to the NAS as `archive\<case-code>.zip`.
3. **Open the ZIP and check it** before going further.
4. Remove the files from the case (🗑 on each file row). The checklist rows, statuses and the
   printable Document Register are unaffected.

Do this only for cases that are genuinely finished, and never for one still under a lender's
or auditor's review.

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
| Backup to the NAS | `npm run backup -- "\\\\NAS\\finaxis-backups"` (or set `BACKUP_DIR`) |
| Check the public URL | `tailscale funnel status` |
| Add / update a user | `cd server && npm run set-user -- <email> "<Name>" <Role> <password>` |

**App URL:** `https://finaxis-los.tail4e8503.ts.net` (Funnel, works anywhere) ·
`http://<server-LAN-ip>:4000` on the office LAN.
**Admin login:** `info@finaxis.co.in` / `Finaxis@Admin2026` — **change this immediately** (Part C).
