import fs from "node:fs";
import pg from "pg";
import { resolveDatabaseUrl } from "./db-tunnel.mjs";

const { Client } = pg;

function usage() {
  console.log(`Usage:
  npm run db:query                               # Connectivity check & table list
  npm run db:query -- "SELECT now()"             # Read-only query
  npm run db:query -- --file path/to/query.sql   # Read-only query from file
  npm run db:query -- --json "SELECT * FROM ..." # Output JSON rows
  npm run db:query -- --write "UPDATE ..."       # Allow writes (disables read-only tx)
  echo "SELECT 1" | npm run db:query             # Read SQL from stdin`);
}

function parseArgs(argv) {
  let allowWrite = false;
  let json = false;
  let filePath = null;
  const sqlParts = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else if (arg === "--write") {
      allowWrite = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--file" || arg === "-f") {
      filePath = argv[i + 1];
      if (!filePath) {
        console.error("Missing file path after --file");
        process.exit(1);
      }
      i += 1;
    } else {
      sqlParts.push(arg);
    }
  }

  return { allowWrite, json, filePath, sql: sqlParts.join(" ").trim() };
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

function sslConfig(connectionString) {
  try {
    const { hostname } = new URL(connectionString);
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
      return false;
    }
  } catch {
    // Fallback to SSL for non-standard URLs
  }
  return { rejectUnauthorized: false };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Run with `npm run db:query` or `node --env-file=.env scripts/db-query.mjs`.");
    process.exit(1);
  }
  const connectionString = await resolveDatabaseUrl(process.env.DATABASE_URL);

  let sql = opts.sql;
  if (opts.filePath) {
    sql = fs.readFileSync(opts.filePath, "utf8").trim();
  } else if (!sql) {
    sql = await readStdin();
  }

  const isDefaultCheck = !sql;
  if (isDefaultCheck) {
    sql = `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `;
  }

  const client = new Client({
    connectionString,
    ssl: sslConfig(connectionString),
    connectionTimeoutMillis: 10000,
  });

  await client.connect();
  try {
    if (!opts.allowWrite) {
      await client.query("BEGIN READ ONLY");
    }

    if (isDefaultCheck) {
      const info = await client.query(
        "SELECT current_database() AS database, current_user AS user, version() AS version",
      );
      const tables = await client.query(sql);
      if (opts.json) {
        console.log(JSON.stringify({ ...info.rows[0], tables: tables.rows.map((r) => r.table_name) }, null, 2));
      } else {
        const meta = info.rows[0];
        console.log(`Connected: ${meta.database} (user: ${meta.user})`);
        console.log(`Public tables (${tables.rows.length}):`);
        console.table(tables.rows);
      }
    } else {
      const result = await client.query(sql);
      const results = Array.isArray(result) ? result : [result];
      for (const res of results) {
        if (opts.json) {
          console.log(JSON.stringify(res.rows ?? [], null, 2));
        } else if (res.rows && res.rows.length > 0) {
          console.table(res.rows);
        } else {
          console.log(`${res.command ?? "OK"}${typeof res.rowCount === "number" ? ` (${res.rowCount} rows)` : ""}`);
        }
      }
    }

    if (!opts.allowWrite) {
      await client.query("ROLLBACK");
    }
  } catch (error) {
    if (!opts.allowWrite) {
      await client.query("ROLLBACK").catch(() => {});
    }
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
