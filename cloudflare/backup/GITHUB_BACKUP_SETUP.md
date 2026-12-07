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

## Current backup status

The first encrypted backup succeeded on 7 December 2026:
- GitHub Actions run: [#3](https://github.com/aarontanofficial/aarontanofficial-anubis-ai/actions/runs/47738273329)
- Release: [anubis-backup-20261207T025046Z-47738273329](https://github.com/aarontanofficial/aarontanofficial-anubis-ai/releases/tag/anubis-backup-20261207T025046Z-47738273329)
- Asset: `anubis-supabase-20261207T025046Z.anubis.enc`
- Size: 135,491 bytes.
- The backup workflow authenticated decryption and byte-for-byte comparison before publishing.

The isolated restore drill also passed on 7 December 2026:
- GitHub Actions run: [#4](https://github.com/aarontanofficial/aarontanofficial-anubis-ai/actions/runs/47748379548)
- Result: 9 public tables, 13 RLS policies, 9 RLS-enabled tables, and 12 foreign-key constraints restored in ephemeral PostgreSQL 17.
- One synthetic Auth user-ID placeholder was created solely to satisfy the public-schema foreign key; no Auth identity or profile was restored.

This proves structural recovery of the specific archive tested. It does not recreate Auth identities, Storage objects, or excluded credentials, and future daily archives are not automatically restored.

## One-time setup

### 1. Create the database connection secret

In Supabase Dashboard, open the ANUBIS project and choose **Connect** to obtain the database connection string. Prefer the **Session pooler** connection string if the direct connection is not reachable from GitHub-hosted runners. Ensure the connection string includes SSL requirements where Supabase specifies them.

In GitHub, open this repository:

**Settings → Secrets and variables → Actions → New repository secret**

Create:

- `SUPABASE_DB_URL` — the database connection string. Treat it as a password.
- `ANUBIS_BACKUP_PASSPHRASE` — a unique random passphrase of at least 24 characters; 32+ random characters is recommended.

Do not send either value in chat, put them in a source file, or commit them. Keep a separate offline copy of the passphrase.

### 2. Backup schedule

The encrypted backup workflow runs daily at **02:17 Asia/Manila** and can also be run manually from **Actions → ANUBIS Encrypted Database Backup → Run workflow**. You can disable the schedule in GitHub Actions at any time.

The workflow:
1. Exports selected `public` application tables.
2. Excludes Gmail OAuth and remote-device credential/command tables.
3. Encrypts the SQL stream using a random salt and nonce, scrypt key derivation, and AES-256-GCM authentication.
4. Decrypts the archive in the runner and byte-compares it with the original dump.
5. Publishes only the encrypted archive as a GitHub Release asset.

### 3. Run the isolated restore drill

Open **Actions → ANUBIS Encrypted Backup Restore Drill → Run workflow**.

This workflow runs manually, plus once when its workflow file is first changed on `main`:
1. Finds the newest GitHub Release containing an `.anubis.enc` asset.
2. Authenticates and decrypts the archive using the repository secret.
3. Starts an ephemeral PostgreSQL 17 service inside the GitHub Actions runner.
4. Creates a minimal local `auth.users` table and seeds synthetic UUID-only placeholder rows from the exported foreign-key columns. These are not real Auth identities and contain no email, password, or profile data.
5. Restores the SQL into that isolated database, with a local `auth.uid()` compatibility stub and a `NOLOGIN` `authenticated` role for the exported RLS policies.
6. Verifies that public tables, RLS policies, RLS-enabled tables, and foreign-key constraints were restored.
7. Deletes the decrypted SQL, synthetic Auth seed file, and downloaded archive from the runner workspace.

The restore drill never connects to or modifies the live Supabase database. It is a structural recovery test; synthetic UUID placeholders exist only to validate foreign keys. It does not recreate Supabase Auth identities, Storage objects, Gmail credentials, remote-device credentials, or external provider secrets.

## Recovery procedure

1. Download the `.anubis.enc` asset from the GitHub Release.
2. On a trusted computer, use Node.js 22 or later and the separately stored passphrase:
   `ANUBIS_BACKUP_PASSPHRASE='your-passphrase' node cloudflare/backup/scripts/decrypt-backup.mjs downloaded.anubis.enc restored.sql`
3. The script authenticates the archive before leaving a usable SQL file. A wrong passphrase or damaged archive fails authentication.
4. Restore only into a prepared Supabase recovery target. The archive does **not** contain Supabase Auth identities, so recovery of real user-owned data requires the corresponding Auth user IDs to exist in the target. For recovery into a different project, create replacement Auth users and prepare an explicit owner-ID remapping plan before loading application rows; that remapping is not automated by this workflow.
5. Review the dump first. It contains table definitions and data, so the target's ANUBIS tables must not already contain conflicting records. Restore using the target database connection string:
   `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f restored.sql`
6. Validate table ownership, RLS policies, and application behavior before considering any production recovery.

Do not run a restore against the live production database without reviewing the SQL, confirming Auth identity mapping, and explicitly deciding how to reconcile existing records.

## Current limitations

- This is encrypted export/restore, not point-in-time recovery.
- It does not back up Auth identities, Storage files, Gmail credentials, remote-device secrets, or external provider secrets.
- The initial restore drill passed. After the initial setup run, the workflow is manual-only; future daily archives are not automatically restored.
- Cloudflare D1 stores backup manifests, synchronization state, and recovery metadata only. It is not a second writable copy of Supabase.
- The Cloudflare health Worker is read-only. It reports the encrypted GitHub Release as public ciphertext storage and does not expose backup or restore operations.
