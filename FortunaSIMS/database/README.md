# Database scripts

PostgreSQL 15 or newer (scripts use `UNIQUE NULLS NOT DISTINCT`).

## Layout
| Path | What |
|---|---|
| `releases/<yyyy-mm-dd>_<feature>/NNN_<name>.sql` | One folder per push. Run the files in number order on an existing database. |
| `../db-sync/backups/FortunaSIMS_Local_20261109_222429.dump` | Master database to import (schema + base data). Upgraded with every release below. |

## Rules
- Schema changes only. Data only for master / configuration rows (settings, approval config).
- Every script is re-runnable (`IF NOT EXISTS`, guarded `DO` blocks, `ON CONFLICT` / `WHERE NOT EXISTS`) and runs in one transaction.
- Back up before applying: `pg_dump -h localhost -U postgres -Fc -f <backup>.dump fortuna_sims_db`.
- Upgrade the master dump in the same push: restore the previous master dump into an empty scratch database, run the new release files, then `pg_dump -Fc --no-owner --no-privileges` over the master dump (no test data, no local logins).

## Releases
| Release | Files (run in order) | In master dump |
|---|---|---|
| `2026-12-08_cycle-count` | `001_cycle_count_schema.sql`, `002_cycle_count_config.sql` | Yes (08-Dec-2026) |
| `2026-12-10_cycle-count-assignment` | `001_assignment_freeze.sql` | Yes (10-Dec-2026) |
| `2026-12-10_cycle-count-assignment` | `002_locked_bins_view.sql` | Yes (10-Dec-2026) |
| `2026-12-10_cycle-count-assignment` | `003_settings_permissions.sql` | Yes (10-Dec-2026) |
| `2026-12-10_cycle-count-execution` | `001_count_execution.sql` | Yes (11-Dec-2026) |
| `2026-12-11_cycle-count-posting` | `001_adjustment_batches.sql` | Yes (11-Dec-2026) |

Run one file: `psql -h localhost -U postgres -d fortuna_sims_db -v ON_ERROR_STOP=1 -f <file>`
