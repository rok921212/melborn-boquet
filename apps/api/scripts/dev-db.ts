/**
 * Local Postgres without Docker, using Postgres binaries from npm (embedded-postgres).
 * Data lives in apps/api/.pgdata. If you have Docker, `docker compose up -d` works too.
 *
 * On Windows the server is started with pg_ctl: postgres.exe refuses to run directly
 * under an Administrator account, and pg_ctl drops those privileges for it.
 */
import EmbeddedPostgres from "embedded-postgres";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import pg from "pg";

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.pgdata");
const port = 5432;
const user = "bloom";
const password = "bloom";
const dbName = "bloom";

const embedded = new EmbeddedPostgres({ databaseDir: dataDir, user, password, port, persistent: true });

if (!existsSync(path.join(dataDir, "PG_VERSION"))) {
  console.log("Initialising a new database cluster in", dataDir);
  await embedded.initialise();
}

let stop: () => Promise<void>;

if (process.platform === "win32") {
  const require = createRequire(createRequire(import.meta.url).resolve("embedded-postgres"));
  const binPkg = require.resolve("@embedded-postgres/windows-x64");
  const { pg_ctl } = (await import(pathToFileURL(binPkg).href)) as { pg_ctl: string };
  const logFile = path.join(dataDir, "server.log");
  execFileSync(pg_ctl, ["start", "-D", dataDir, "-o", `-p ${port}`, "-l", logFile, "-w"], { stdio: "inherit" });
  stop = async () => {
    execFileSync(pg_ctl, ["stop", "-D", dataDir, "-m", "fast"], { stdio: "inherit" });
  };
} else {
  await embedded.start();
  stop = () => embedded.stop();
}

// Create the app database if it does not exist yet.
const admin = new pg.Client({ host: "localhost", port, user, password, database: "postgres" });
await admin.connect();
const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (!rowCount) await admin.query(`CREATE DATABASE ${dbName}`);
await admin.end();

console.log(`Postgres running: postgresql://${user}:${password}@localhost:${port}/${dbName}  (Ctrl+C to stop)`);

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  await stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
setInterval(() => {}, 1 << 30); // keep the process alive
