# ANUBIS Free-First Backup Foundation

This directory contains the Cloudflare D1 metadata schema and a minimal Workers health API.

## Cost and safety boundaries

- R2 is intentionally not used.
- No paid Cloudflare plan, automatic top-up, or paid fallback is configured.
- Supabase remains the primary source of truth.
- D1 stores backup manifests, synchronization state, and recovery-event metadata only.
- This service does **not** store conversations, Gmail tokens, device tokens, credentials, or raw database exports.
- The public endpoint is read-only: `GET /health`. No backup write or restore endpoint is exposed.

## Deploy

The Worker is deployed as `anubis-backup-api` and binds to the existing D1 database `anubis-backup`.

Apply the SQL in `schema.sql` to that D1 database before testing `/health`.

## Current implementation boundary

This is the metadata/control-plane foundation, not a completed database backup. Supabase export, client-side encryption, private archive storage, integrity verification, and restore drills remain separate steps. They must not be enabled until the encryption-key custody and private storage destination are configured.


## GitHub encrypted database archive

The repository also includes a free-first encrypted Supabase export workflow:
- Setup and recovery guide: [GITHUB_BACKUP_SETUP.md](./GITHUB_BACKUP_SETUP.md)
- Scheduled workflow: [anubis-backup.yml](../../.github/workflows/anubis-backup.yml)
- Authenticated AES-256-GCM utilities: [scripts](./scripts/)

The archive is encrypted before upload. Because the ANUBIS source repository is public, GitHub Release assets are public ciphertext, not private files. Do not upload a plain SQL dump or passphrase.

The first real backup remains pending until the two GitHub Actions secrets are configured and a manual workflow run succeeds. Supabase Auth identities are not included; see the recovery guide for the resulting restore requirements.
