# ANUBIS Free-First Backup Foundation

This directory contains the Cloudflare D1 metadata schema, the read-only Workers health API, and the encrypted Supabase backup utilities.

## Cost and safety boundaries

- R2 is intentionally not used.
- No paid Cloudflare plan, automatic top-up, or paid fallback is configured.
- Supabase remains the primary source of truth.
- D1 stores backup manifests, synchronization state, and recovery-event metadata only.
- This service does **not** store conversations, Gmail tokens, device tokens, credentials, or raw database exports.
- The public endpoint is read-only: `GET /health`. No backup write or restore endpoint is exposed.
- The GitHub Release asset is publicly downloadable ciphertext because this source repository is public. It is not private storage.

## Deployed infrastructure

- Worker: `anubis-backup-api`
- D1 database: `anubis-backup` (APAC)
- Health endpoint: [https://anubis-backup-api.exbyahyah03.workers.dev/health](https://anubis-backup-api.exbyahyah03.workers.dev/health)
- The Worker is bound to D1 and the account's `workers.dev` subdomain is enabled.
- The endpoint reports backup storage type and limitations; it does not expose archive contents or credentials.
- [ANUBIS Cloudflare Health Check](../../.github/workflows/anubis-cloudflare-health-check.yml) verifies the public endpoint and its current D1-backed status from a GitHub Actions runner.

## Backup and recovery status

- The encrypted Supabase public-schema backup workflow has completed its first successful run.
- The archive uses scrypt key derivation and AES-256-GCM authenticated encryption.
- The workflow decrypts the archive in the runner and byte-compares it with the original SQL before publishing.
- A separate restore drill is defined at [anubis-restore-drill.yml](../../.github/workflows/anubis-restore-drill.yml). It restores into an ephemeral PostgreSQL service inside GitHub Actions, never into the live Supabase project.
- The first restore drill passed on 7 December 2026: 9 public tables, 13 RLS policies, 9 RLS-enabled tables, and 12 foreign-key constraints restored successfully. See [run #4](https://github.com/aarontanofficial/aarontanofficial-anubis-ai/actions/runs/47748379548).
- This proves recovery of the selected public-schema archive tested. Future daily archives are not automatically restored; rerun the manual drill after important backup changes.

## Files

- Schema: [schema.sql](./schema.sql)
- Worker source: [worker/index.js](./worker/index.js)
- Setup and recovery guide: [GITHUB_BACKUP_SETUP.md](./GITHUB_BACKUP_SETUP.md)
- Scheduled backup workflow: [anubis-backup.yml](../../.github/workflows/anubis-backup.yml)
- Manual restore drill: [anubis-restore-drill.yml](../../.github/workflows/anubis-restore-drill.yml)
- Authenticated encryption utilities: [scripts](./scripts/)

Supabase Auth identities, Storage objects, Gmail OAuth credentials, and remote-device credentials are excluded. Review the recovery guide before any real restore.