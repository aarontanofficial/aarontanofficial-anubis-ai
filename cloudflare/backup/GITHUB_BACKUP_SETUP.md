# ANUBIS encrypted Supabase backups (free-first)

This workflow creates an encrypted export of selected ANUBIS application data and publishes only the encrypted archive as a GitHub Release asset.

## Security and cost boundaries

- The ANUBIS source repository is public. **Never upload a plain SQL dump, API key, database password, or backup passphrase to Git.**
- Release assets in this public repository are publicly downloadable ciphertext. AES-256-GCM authenticated encryption protects the contents, but release timestamps and archive sizes remain visible.
- The passphrase is not stored in this repository. Keep it in a password manager and a separate offline recovery location. Losing it makes the encrypted archives unrecoverable.
- The workflow excludes Gmail OAuth tokens/state and remote-device/pairing/command tables. It exports only the `public` schema; Supabase Auth users and Storage objects are not included.
- Supabase remains the primary database. This archive is a recovery copy, not live replication or automatic failover.
- No R2, paid Cloudflare service, automatic paid fallback, or top-up is used.
- GitHub Actions schedules and free usage allowances can change. Monitor usage and disable the schedule if it approaches a paid threshold.
- Old releases are not automatically deleted. Review retention manually so backups are not removed unexpectedly.

## One-time setup

### 1. Create the database connection secret

In Supabase Dashboard, open the ANUBIS project and choose **Connect** to obtain the database connection string. Prefer the **Session pooler** connection string if the direct connection is not reachable from GitHub-hosted runners. Ensure the connection string includes SSL requirements where Supabase specifies them.

In GitHub, open this repository:

**Settings → Secrets and variables → Actions → New repository secret**

Create:

- `SUPABASE_DB_URL` — the database connection string. Treat it as a password.
- `ANUBIS_BACKUP_PASSPHRASE` — a unique random passphrase of at least 24 characters; 32+ random characters is recommended.

Do not send either value in chat, put them in a source file, or commit them. Keep a separate offline copy of the passphrase.

### 2. Run a first backup

Open **Actions → ANUBIS Encrypted Database Backup → Run workflow**. The workflow:
1. Exports the selected `public` application tables.
2. Excludes Gmail OAuth and remote-device credential/command tables.
3. Encrypts the SQL stream using a random salt and nonce, scrypt key derivation, and AES-256-GCM authentication.
4. Decrypts the archive in the runner and byte-compares it with the original dump.
5. Publishes only the authenticated encrypted archive as a GitHub Release asset.

A successful run and a release asset are required before calling the backup operational.

### 3. Schedule

After a successful manual run, the workflow runs daily at **02:17 Asia/Manila**. You can disable the workflow schedule in GitHub Actions at any time.

## Recovery procedure

1. Download the `.anubis.enc` asset from the GitHub Release.
2. On a trusted computer, use Node.js 22 or later and the separately stored passphrase:
   `ANUBIS_BACKUP_PASSPHRASE='your-passphrase' node cloudflare/backup/scripts/decrypt-backup.mjs downloaded.anubis.enc restored.sql`
3. The script authenticates the archive before leaving a usable SQL file. A wrong passphrase or damaged archive fails authentication.
4. Restore only into a prepared Supabase recovery target. The archive does **not** contain Supabase Auth identities, so its foreign-key references require the corresponding Auth user IDs to exist in the target. For recovery into a different project, create replacement Auth users and prepare an explicit owner-ID remapping plan before loading application rows; that remapping is not automated by this workflow.
5. Review the dump first. It contains table definitions and data, so the target's ANUBIS tables must not already contain conflicting records. Restore using the target database connection string:
   `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f restored.sql`
6. Validate table ownership, RLS policies, and application behavior before considering any production recovery.

Do not run a restore against the live production database without reviewing the SQL, confirming Auth identity mapping, and explicitly deciding how to reconcile existing records.

## Current limitations

- This is encrypted export/restore, not point-in-time recovery.
- It does not back up Auth identities, Storage files, Gmail credentials, remote-device secrets, or external provider secrets.
- A first backup has not been run until the required GitHub secrets are configured and the workflow succeeds.
- Cloudflare D1 currently holds only backup metadata schema and initial sync-state rows. The backup workflow is not yet connected to D1 status reporting.
- The Cloudflare health Worker is deployed, but its public `workers.dev` hostname requires the account's initial workers.dev subdomain to be created in the Cloudflare Dashboard before it can be reached.
