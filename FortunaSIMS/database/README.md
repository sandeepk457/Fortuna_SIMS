# Database changes

PostgreSQL 15 or newer (the changes use `UNIQUE NULLS NOT DISTINCT`).

## Files
| File | What |
|---|---|
| `fortuna_sims_db_changes.sql` | Every database change in one file, in numbered sections. Safe on any copy of `fortuna_sims_db`, as often as needed. |
| `../db-sync/Update-FortunaSIMS-Db.ps1` | Brings a machine up to date: local settings, backup, the changes file, sign-in check. |
| `../db-sync/backups/FortunaSIMS_Local_20261109_222429.dump` | Main setup file: database to import on a new machine (schema + base data), kept up to date with every section of the changes file. |

## Run on any machine
1. Pull the branch.
2. From the repo folder run `powershell -ExecutionPolicy Bypass -File FortunaSIMS\db-sync\Update-FortunaSIMS-Db.ps1`. It:
   - asks for the local `postgres` password;
   - adds `JWT_SECRET` to `backend\.env.local` and `NEXT_PUBLIC_API_URL` to `.env.local` when missing (git-ignored, one per machine);
   - backs up the database to `db-sync\backups\FortunaSIMS_Local_BeforeChanges_<time>.dump` (`-SkipBackup` skips it);
   - runs the changes file in one transaction: all or nothing;
   - shows users per role, who can sign in and their Cycle Count rights.
3. If it says settings changed: restart the backend and the web app, then sign in again.

New machine: create and restore the database first, then step 2:
```powershell
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres fortuna_sims_db
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -U postgres -d fortuna_sims_db --no-owner --no-privileges FortunaSIMS\db-sync\backups\FortunaSIMS_Local_20261109_222429.dump
```

## Move the same changes to PROD (Neon), after local testing
1. Take a PROD backup and test the changes file on a local restore of it first.
2. Set `NEON_DATABASE_URL` for the session, then run `powershell -ExecutionPolicy Bypass -File FortunaSIMS\db-sync\Update-FortunaSIMS-Db.ps1 -Target Prod`. It:
   - always backs up Neon to `db-sync\backups\FortunaSIMS_Neon_BeforeChanges_<time>.dump` and stops if the backup fails or is empty;
   - shows the host and waits for `APPLY PROD` (anything else cancels, nothing changes);
   - runs the same changes file in one transaction, then shows the sign-in check;
   - never touches `.env` files.
3. The PROD backend server needs its own `JWT_SECRET` environment variable (32+ characters), then a restart; otherwise Cycle Count signs users out there too.

`Sync-FortunaSIMS-Neon.ps1` is different: it replaces the whole Neon database with the local one, data included.

## Rules for new changes
- Add each change at the end of `fortuna_sims_db_changes.sql` as the next section (`-- NN | yyyy-mm-dd | what`) and add a row below. Never edit or remove an earlier section.
- Every statement checks first: `IF NOT EXISTS`, guarded `DO` blocks, `ON CONFLICT DO NOTHING` / `WHERE NOT EXISTS`. Seed rows never overwrite values changed in the app.
- Schema changes; data only for master / configuration rows and agreed data corrections.
- Prove it on a scratch copy: run the file twice; the second run changes nothing.
- Then upgrade the import dump: restore it into a scratch database, run the changes file, `pg_dump -Fc --no-owner --no-privileges` over the same dump file name, drop the scratch database.

## Sections
| # | Date | Change |
|---|---|---|
| 01 | 2026-12-08 | Cycle Count schema |
| 02 | 2026-12-08 | Cycle Count configuration rows (settings, reason codes, approval config) |
| 03 | 2026-12-10 | CCP Assignment + freeze switch |
| 04 | 2026-12-10 | Locked bins view |
| 05 | 2026-12-10 | Settings defaults, role permissions, settings history, reason code audit |
| 06 | 2026-12-10 | Count Execution: Paused status, task number, counter remarks |
| 07 | 2026-12-11 | Stock Adjustment Posting: adjustment batches + reversal |
| 08 | 2027-01-01 | User role and status spelling (exact names for Cycle Count sign-in and rights) |
