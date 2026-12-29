import net from "node:net";

export function tunnelPort() {
  return Number(process.env.FUNDA_TUNNEL_PORT || 54329);
}

export function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port, timeout: 1000 });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

/** Points the connection string at the local tunnel when `npm run tunnel` is running. */
export async function resolveDatabaseUrl(connectionString) {
  const port = tunnelPort();
  if (!(await isPortOpen(port))) return connectionString;
  const url = new URL(connectionString);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return url.toString();
}
