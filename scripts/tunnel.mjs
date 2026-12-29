import { spawn, spawnSync } from "node:child_process";
import { isPortOpen, tunnelPort } from "./db-tunnel.mjs";

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set in .env.");

const port = tunnelPort();
const target = process.env.FUNDA_SSH_TARGET || `root@${new URL(process.env.DATABASE_URL).hostname}`;
if (target.startsWith("-")) fail("FUNDA_SSH_TARGET must look like user@host.");

if (await isPortOpen(port)) fail(`Port ${port} is already in use. The tunnel may already be open.`);

// Container IPs change on redeploy, so the address is looked up on every run.
const lookup = spawnSync(
  "ssh",
  [
    "-o", "ConnectTimeout=10",
    target,
    `docker ps -q | xargs docker inspect --format '{{.Name}}|{{.Config.Image}}|{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}'`,
  ],
  { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] },
);
if (lookup.error) fail(lookup.error.message);
if (lookup.status !== 0) fail(`Could not look up the database on ${target}.`);

const wanted = process.env.FUNDA_DB_CONTAINER;
const matches = lookup.stdout
  .trim()
  .split("\n")
  .map((line) => {
    const [name = "", image = "", ips = ""] = line.split("|");
    return { name: name.replace(/^\//, ""), image, ip: ips.trim().split(/\s+/)[0] };
  })
  .filter(({ name, image }) => (wanted ? name === wanted : /(^|\/)supabase\/postgres[:@]/.test(image)));

if (matches.length !== 1) {
  fail(
    matches.length === 0
      ? "No matching Postgres container found. Set FUNDA_DB_CONTAINER in .env."
      : `Several Postgres containers found. Set FUNDA_DB_CONTAINER in .env to one of:\n${matches.map((m) => `  ${m.name}`).join("\n")}`,
  );
}
const [{ name, ip }] = matches;
if (!ip) fail(`Container ${name} has no network address.`);

const ssh = spawn(
  "ssh",
  [
    "-N",
    "-o", "ConnectTimeout=10",
    "-o", "ExitOnForwardFailure=yes",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-L", `127.0.0.1:${port}:${ip}:5432`,
    target,
  ],
  { stdio: "inherit" },
);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    ssh.kill("SIGTERM");
  });
}
ssh.on("error", (error) => fail(error.message));
ssh.on("exit", (code) => {
  console.log("Tunnel closed.");
  process.exit(stopping ? 0 : code || 1);
});

while (!(await isPortOpen(port))) {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
console.log(`Tunnel open: 127.0.0.1:${port} -> ${name}. Press Ctrl+C to close.`);
