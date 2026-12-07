import { readFileSync } from "node:fs";

const input = process.argv[2];
if (!input) {
  console.error("Usage: node seed-auth-stubs.mjs <decrypted-dump.sql>");
  process.exit(2);
}

const sql = readFileSync(input, "utf8");
const lines = sql.split(/\r?\n/);
const authColumns = new Map([
  ["projects", ["owner_id"]],
  ["project_memories", ["owner_id"]],
  ["user_profiles", ["id"]],
  ["action_requests", ["owner_id"]],
  ["audit_events", ["owner_id"]],
  ["conversation_messages", ["owner_id"]],
  ["anubis_voice_usage", ["user_id"]],
  ["reminders", ["owner_id"]],
  ["morning_briefs", ["owner_id"]],
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = new Set();

for (let i = 0; i < lines.length; i++) {
  const match = lines[i].match(/^COPY public\."?([a-zA-Z0-9_]+)"? \((.*)\) FROM stdin;$/);
  if (!match) continue;

  const table = match[1];
  const wanted = authColumns.get(table);
  if (!wanted) continue;

  const columns = match[2].split(/,\s*/).map((column) => column.replace(/^"|"$/g, ""));
  const indexes = wanted.map((column) => columns.indexOf(column)).filter((index) => index >= 0);
  if (!indexes.length) continue;

  for (i++; i < lines.length && lines[i] !== "\\."; i++) {
    const fields = lines[i].split("\t");
    for (const index of indexes) {
      const value = fields[index];
      if (value && value !== "\\N" && uuidPattern.test(value)) ids.add(value.toLowerCase());
    }
  }
}

if (ids.size === 0) {
  console.error("No referenced Auth user IDs were found in the selected public-schema export.");
  process.exit(1);
}

const values = [...ids].sort().map((id) => "('" + id + "'::uuid)").join(",\n");
process.stdout.write("INSERT INTO auth.users (id) VALUES\n" + values + "\nON CONFLICT (id) DO NOTHING;\n");
console.error("Prepared " + ids.size + " synthetic Auth reference IDs for the isolated restore only.");
