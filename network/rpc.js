// JSON-RPC over HTTP (public modules) and over IPC (admin and clique, never exposed on HTTP).
import { connect } from "node:net";

const TIMEOUT = 5_000;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const unwrap = ({ error, result }) => {
  if (error) throw new Error(error.message);
  return result;
};

export async function http(node, method, ...params) {
  const response = await fetch(node.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return unwrap(await response.json());
}

export function ipc(node, method, ...params) {
  return new Promise((resolve, reject) => {
    const socket = connect(node.ipc);
    let data = "";
    const finish = (settle, value) => { socket.destroy(); settle(value); };
    socket.setTimeout(TIMEOUT, () => finish(reject, new Error(`IPC timeout on ${node.actor}`)));
    socket.on("error", (error) => finish(reject, error));
    socket.on("connect", () => socket.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })));
    socket.on("data", (chunk) => {
      data += chunk;
      let message;
      try { message = JSON.parse(data); } catch { return; } // incomplete, wait for more
      try { finish(resolve, unwrap(message)); } catch (error) { finish(reject, error); }
    });
  });
}

export async function waitFor(check, { timeout = 60_000, every = 250, what = "condition" } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out after ${timeout / 1000} s waiting for: ${what}`);
    await sleep(every);
  }
}

export async function head(node) {
  const block = await http(node, "eth_getBlockByNumber", "latest", false);
  return { number: Number(block.number), hash: block.hash, timestamp: Number(block.timestamp) };
}
export const blockAt = (node, number) => http(node, "eth_getBlockByNumber", `0x${number.toString(16)}`, false);

// Resolves when every node has the same head (number and hash).
export function waitForSameHead(nodes, options) {
  return waitFor(async () => {
    const heads = await Promise.all(nodes.map(head));
    return heads.every((h) => h.hash === heads[0].hash) && heads;
  }, { what: "same head on all nodes", ...options });
}
