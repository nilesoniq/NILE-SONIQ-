# NileSoniq Partner Platform — Production Migration and Backup/Restore Plan

**Prepared:** 2026-12-30  
**Repository:** `nilesoniq/NILE-SONIQ-`, branch `main`  
**Status:** Planning document only — no production changes authorised or performed  
**Decision:** Production migration remains **NO-GO** until all gates below pass and the owner separately approves the migration and any Worker configuration/deployment.

## 1. Scope and safety boundary

This plan covers preparation, validation, backup, migration sequencing, post-migration checks, and recovery for `migrations/20261230_partner_platform_v1.sql`.

This work has not:
- executed production DDL or DML;
- added a production `PARTNER_DB` binding;
- deployed or changed the production Worker;
- created production partner accounts or credentials;
- copied production artist, song, rights, financial, or user data into staging;
- enabled partner settlement or artist wallet credits.

The production Worker currently binds `DB` to the existing `nilesoniq-db` D1 database and `MEDIA_BUCKET` to the production media bucket. The production Wrangler configuration does **not** currently declare `PARTNER_DB`. The isolated `partner_staging` environment binds `DB` and `PARTNER_DB` to the same staging D1 database and uses a separate staging R2 bucket. Keep these environments separate.

## 2. Live schema inspection completed

A read-only query against the live production D1 database's `sqlite_master` was performed on 2026-12-30. It returned the definitions for the relevant parent and rights tables.

Verified from the live schema:
- `songs` exists and its primary key `id` is `TEXT`.
- `artists` exists and its primary key `id` is `TEXT`.
- `song_rightsholders` exists and its primary key `id` is `TEXT`.
- Existing rights tables include `artist_agreements`, `song_permissions`, `song_rights`, `song_rightsholders`, `rights_evidence`, `rights_audit_events`, `artist_song_claims`, and `song_upload_history`.
- The live `songs` schema includes existing catalogue and AI-screening/consent fields. The live `artists` schema includes existing artist and earnings fields. These are existing application tables and must remain untouched by this partner migration.
- Existing song and artist identifiers are text-based, matching the partner migration's declared foreign-key column types.

The partner migration's declared external foreign-key targets are `songs(id)`, `artists(id)`, and `song_rightsholders(id)`. The live definitions confirm that those parent tables and ID columns exist with the expected type.

**Still required before migration:** a complete, freshly exported production schema must be compared against the exact migration and the current `worker.js` queries. The read-only inspection above was a targeted compatibility check, not a complete schema dump, restore test, or independent database review. Run `PRAGMA foreign_key_check` and inspect the relevant `PRAGMA foreign_key_list(...)` results on the isolated production-shaped clone as part of the test gate.

## 3. Migration file review

The current migration creates partner-specific tables using `CREATE TABLE IF NOT EXISTS`, adds partner-specific indexes using `CREATE INDEX IF NOT EXISTS`, and creates two append-only audit triggers using `CREATE TRIGGER IF NOT EXISTS`.

The migration creates partner data structures for:
- partner accounts, credentials and agreements;
- commercial schedules and schedule rules;
- catalogue grants and point-in-time rights decisions;
- playback sessions;
- usage report batches and events;
- royalty calculation runs, allocations and adjustments;
- partner statements and settlements;
- API audit events and idempotency keys.

The SQL file contains no `ALTER TABLE`, `UPDATE`, `DELETE`, or `INSERT` against existing application tables. Its declared foreign keys point from new partner tables to the existing parent tables. This is a static review of the current file, not proof that every future code path is isolated.

### Required preflight review

Before any production execution:
1. Pin the exact Git commit and SHA-256 hash of the migration file and reviewed `worker.js`.
2. Compare every table, index, trigger, CHECK constraint, default, unique constraint and foreign key with a fresh production schema export.
3. Confirm no object name collides with any existing production table, index or trigger.
4. Confirm all foreign-key parent keys are valid primary/unique keys and all referenced columns have compatible types.
5. Execute the exact migration on a fresh isolated clone/fixture database using the same D1/SQLite execution path intended for production.
6. Run the migration a second time on that disposable test database to confirm the `IF NOT EXISTS` statements behave as expected. Review any non-idempotent side effects before approval.
7. Test the current application Worker against the migrated clone, with synthetic fixtures only. Do not copy production personal, artist, song, rights-evidence or financial records into the clone.
8. Review the migration and the Worker changes independently. The SQL migration alone does not authorise production partner access.

## 4. Backup plan — mandatory before production DDL

### 4.1 D1 export

Use the existing Wrangler workflow and the exact production database name from the reviewed production configuration. The following commands are **instructions for a later approved maintenance window**; they have not been run:

```sh
npx wrangler d1 export nilesoniq-db --remote --output=./backups/nilesoniq-db-pre-partner-YYYYMMDD-HHMM.sql
```

Also export a schema-only copy for comparison:

```sh
npx wrangler d1 export nilesoniq-db --remote --output=./backups/nilesoniq-db-schema-pre-partner-YYYYMMDD-HHMM.sql --no-data
```

Use a timestamped, access-restricted backup location. Keep the full data export encrypted at rest and limit access to the owner and specifically authorised operators. Do not commit SQL exports, credentials, personal data or production records to GitHub.

After export:
- confirm Wrangler reports successful completion;
- confirm the files exist and are non-empty;
- calculate and record SHA-256 hashes;
- verify the export includes the expected schema and data and is not truncated;
- store a second protected copy outside the working phone/device;
- record who created, verified and accessed each backup.

Cloudflare's D1 export guide documents `wrangler d1 export --remote` and importing SQL with `wrangler d1 execute --remote --file`: https://developers.cloudflare.com/d1/best-practices/import-export-data/

### 4.2 D1 point-in-time recovery

Before the maintenance window, record the current D1 Time Travel bookmark and confirm the available recovery window. Cloudflare documents Wrangler's D1 Time Travel info and restore commands here: https://developers.cloudflare.com/d1/reference/time-travel/

Do not rely on Time Travel as the only backup. Keep the independently exported SQL backup. A restore can overwrite the live database, so any restore must be a separately approved incident action after assessing writes made since the target point.

### 4.3 R2 media

A D1 export does not back up audio, artwork, uploaded evidence, or other R2 objects. Before migration, record the production R2 bucket's object inventory and relevant object metadata (keys, sizes, ETags/checksums where available, and timestamps). Confirm the bucket's existing backup/versioning/retention arrangements and prepare a separate protected media backup or recovery method.

Do not copy the production media bucket into the staging bucket. If an R2 recovery copy is ever needed, validate it independently and keep private rights evidence access-controlled.

## 5. Restore rehearsal — isolated environment only

Before production approval:
1. Create a disposable isolated D1 database with a production-shaped schema. Do not use the live production database as the rehearsal target.
2. Restore/import a sanitised test export or construct the required parent schema and synthetic fixtures. Do not move production personal, artist, catalogue, rights evidence, user, partner or financial data into staging.
3. Import the backup using the documented Wrangler D1 execute path only in that isolated database.
4. Confirm table counts, schema objects, indexes, triggers, foreign keys and representative read queries.
5. Apply the partner migration to the isolated database and run all static, runtime and HTTP integration tests.
6. Rehearse recovery on the disposable database. Confirm the restore procedure actually returns it to the expected pre-migration state.
7. Record duration, errors, checksums and operator actions. A restore that has not been rehearsed is not a verified restore plan.

Cloudflare warns that restoring a D1 backup overwrites the database in place; keep a manual backup before any restore: https://developers.cloudflare.com/d1/reference/backups/

## 6. Production migration sequence — only after separate owner approval

A future approved window should use this order:

1. Freeze partner-related code changes and identify the exact reviewed commit.
2. Confirm the latest production schema export and backup are complete, verified and protected.
3. Record the current D1 Time Travel bookmark.
4. Confirm the production Worker is still in its expected pre-migration configuration and that no partner production credentials or public partner access exist.
5. Run the reviewed migration once against the production D1 database using the approved operator and reviewed command. Do not combine this with unrelated application migrations.
6. Capture the execution output and timestamp. Stop immediately on any SQL error or unexpected object collision; do not improvise edits in production.
7. Run the post-migration read-only checks in section 7.
8. Keep partner endpoints unavailable until a separate reviewed production Worker binding/configuration change is approved and deployed.
9. Do not issue real partner credentials or enable production settlements as part of the schema migration.

### Binding design

The current staging configuration intentionally points `DB` and `PARTNER_DB` to the **same** D1 database because partner tables have foreign keys into the song and rights parent tables. The current production configuration has only `DB`.

If the reviewed Worker continues to require `PARTNER_DB`, the production binding design should be reviewed as a separate change. The likely safe pattern is to bind both names to the same production D1 database, not to the staging database or a second unrelated D1 database. This must be confirmed against the exact Worker code and D1 foreign-key behavior before changing production configuration.

## 7. Post-migration verification checklist

All checks must be read-only and recorded:
- [ ] Every expected partner table exists.
- [ ] Every expected partner index exists.
- [ ] Both partner audit append-only triggers exist.
- [ ] `PRAGMA foreign_key_check` returns no rows.
- [ ] Foreign-key definitions match the reviewed migration.
- [ ] Existing `songs`, `artists`, rights and financial table definitions are unchanged from the pre-migration schema export.
- [ ] Existing catalogue, artist, rights, financial and PesaJet table row counts are unchanged.
- [ ] Existing artist earnings, artist wallets, wallet transactions, platform ledgers, payouts, withdrawals and PesaJet records are unchanged.
- [ ] New partner tables contain zero real partner, credential, usage, royalty, statement or settlement rows immediately after schema migration.
- [ ] No production partner credential exists.
- [ ] Existing site, artist, admin, upload, download, playback, wallet and withdrawal smoke tests pass.
- [ ] Partner API remains unavailable until its production binding/configuration and security gates are separately approved.

For financial comparisons, capture read-only pre-migration snapshots of the relevant counts and aggregate totals and compare them after migration. Do not run any update or repair query as part of verification.

## 8. Data and finance isolation requirements

The migration must not change existing song rows, artist rows, rights records, artist earnings, artist wallets, wallet transactions, platform balances, platform financial ledger, PesaJet balance/transactions, payout or withdrawal records.

Partner royalty calculation remains preview/dry-run only. Partner statements and settlement tables are schema structures, not permission to pay. Artist wallet credits, platform settlements, and existing financial ledger integration remain disabled unless separately designed, reviewed, tested and explicitly approved.

No synthetic staging rate, split or test fixture should be treated as an approved commercial rate.

## 9. Recovery / rollback decision tree

- **Before migration:** if any backup, schema comparison, restore rehearsal or approval gate fails, stop. Production remains unchanged.
- **Migration fails before completion:** stop and preserve execution logs. Do not blindly rerun. Inspect which objects were created and compare with the migration; decide recovery only after reviewing the actual state.
- **Migration completes but verification fails:** keep partner access disabled. Preserve logs and the pre-migration export/bookmark. Do not attempt an improvised destructive down migration.
- **Unexpected impact to existing application data:** declare an incident, stop partner rollout, preserve evidence and assess writes since the backup/bookmark. Restore only with explicit owner approval and a documented impact assessment because restoring D1 can overwrite legitimate writes made after the backup point.
- **Migration succeeds and checks pass:** keep partner endpoints disabled until the separate Worker binding, legal, rights, commercial, security and operational gates are approved.

Prefer a tested restore from the protected backup or an explicitly selected Time Travel bookmark over an unreviewed hand-written down migration. A down migration that drops partner tables could destroy newly recorded audit or usage evidence and is not an automatic rollback.

## 10. Approval gates

Production migration may proceed only after all of the following are true:
- [ ] Fresh production schema export reviewed against the exact migration and Worker code.
- [ ] Migration passes on an isolated production-shaped clone.
- [ ] Backup export verified, hashed, protected and stored separately.
- [ ] D1 Time Travel bookmark recorded and recovery window checked.
- [ ] R2 media recovery/inventory plan verified separately.
- [ ] Restore rehearsal completed successfully.
- [ ] Independent technical review signs off the migration.
- [ ] Existing application and finance isolation tests pass.
- [ ] Legal, rights, commercial and security launch blockers in the production-readiness review are resolved.
- [ ] Owner explicitly approves the specific production D1 migration.
- [ ] Owner separately approves any production Worker binding/configuration change and deployment.
- [ ] Owner separately approves any real partner credential issuance and any settlement enablement.

## 11. Current conclusion

The live schema inspection supports the migration's three declared parent-table ID references, but it does not replace a full export comparison and restore rehearsal. The migration is structurally additive by static inspection, but production migration remains **NO-GO** until all approval gates pass.

**No production migration, backup export, restore, Worker binding change, deployment, credential issuance or settlement action was performed while preparing this plan.**
