import { createCipheriv, randomBytes, scrypt, createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, stat, unlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const MAGIC = Buffer.from("ANUBISBK");
const VERSION = 1;
const passphrase = process.env.ANUBIS_BACKUP_PASSPHRASE ?? "";
const [input, output] = process.argv.slice(2);

if (!input || !output) throw new Error("Usage: node encrypt-backup.mjs <input.sql> <output.anubis.enc>");
if (passphrase.length < 24) throw new Error("ANUBIS_BACKUP_PASSPHRASE must contain at least 24 characters.");

const salt = randomBytes(16);
const iv = randomBytes(12);
const key = await scryptAsync(passphrase, salt, 32, {
  N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024
});
const cipher = createCipheriv("aes-256-gcm", key, iv);
const tempDir = await mkdtemp(join(tmpdir(), "anubis-backup-"));
const encryptedTemp = join(tempDir, "payload.bin");

try {
  await pipeline(createReadStream(input), cipher, createWriteStream(encryptedTemp, { mode: 0o600 }));
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv]);
  const tag = cipher.getAuthTag();
  const archiveStream = Readable.from((async function* () {
    yield header;
    for await (const chunk of createReadStream(encryptedTemp)) yield chunk;
    yield tag;
  })());
  await pipeline(archiveStream, createWriteStream(output, { mode: 0o600 }));

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(output)) hash.update(chunk);
  const info = await stat(output);
  console.log(JSON.stringify({
    output, bytes: info.size, sha256: hash.digest("hex"),
    format: "ANUBISBK v1 AES-256-GCM"
  }));
} finally {
  await unlink(encryptedTemp).catch(() => {});
  await rm(tempDir, { recursive: true, force: true });
}
