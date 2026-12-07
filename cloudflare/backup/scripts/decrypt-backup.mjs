import { createDecipheriv, scrypt, createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const MAGIC = Buffer.from("ANUBISBK");
const HEADER_BYTES = 8 + 1 + 16 + 12;
const TAG_BYTES = 16;
const passphrase = process.env.ANUBIS_BACKUP_PASSPHRASE ?? "";
const [input, output] = process.argv.slice(2);

if (!input || !output) throw new Error("Usage: node decrypt-backup.mjs <input.anubis.enc> <output.sql>");
if (passphrase.length < 24) throw new Error("ANUBIS_BACKUP_PASSPHRASE must contain at least 24 characters.");

const info = await stat(input);
if (info.size <= HEADER_BYTES + TAG_BYTES) throw new Error("Backup archive is too small or invalid.");
const handle = await open(input, "r");

try {
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  await handle.read(header, 0, HEADER_BYTES, 0);
  await handle.read(tag, 0, TAG_BYTES, info.size - TAG_BYTES);

  if (!header.subarray(0, 8).equals(MAGIC) || header[8] !== 1) {
    throw new Error("Unsupported or invalid ANUBIS backup format.");
  }

  const salt = header.subarray(9, 25);
  const iv = header.subarray(25, 37);
  const key = await scryptAsync(passphrase, salt, 32, {
    N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024
  });
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  try {
    await pipeline(
      createReadStream(input, { start: HEADER_BYTES, end: info.size - TAG_BYTES - 1 }),
      decipher,
      createWriteStream(output, { mode: 0o600 })
    );
  } catch {
    await unlink(output).catch(() => {});
    throw new Error("Backup authentication failed. The passphrase may be wrong or the archive may be damaged.");
  }

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(output)) hash.update(chunk);
  console.log(JSON.stringify({
    output, bytes: (await stat(output)).size,
    sha256: hash.digest("hex"), authenticated: true
  }));
} finally {
  await handle.close();
}
