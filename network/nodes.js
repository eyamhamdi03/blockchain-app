// Life cycle of the Geth nodes: install, initialise, start, connect, stop.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SigningKey, encryptKeystoreJson } from "ethers";
import { ACCOUNTS, DAG_DIR, GETH, GETH_ARCHIVES, HERE, HOME, NETWORKS, PASSWORD } from "./config.js";
import { http, ipc, sleep, waitFor } from "./rpc.js";

const pidFile = (node) => join(node.dir, "geth.pid");
const passwordFile = () => join(HOME, "password.txt");

export async function installGeth() {
  if (existsSync(GETH)) return;
  const archive = GETH_ARCHIVES[process.platform];
  if (!archive) throw new Error("No pinned Geth archive for this system: set the GETH variable to a Geth 1.11.x binary");
  console.log(`Downloading ${archive.file}`);
  const response = await fetch(`https://gethstore.blob.core.windows.net/builds/${archive.file}`);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== archive.sha256) throw new Error("Geth archive: wrong SHA-256");
  const dir = join(HOME, "dl");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, archive.file), bytes);
  // Windows ships bsdtar, which also reads zip. Full path: Git Bash has another tar first in PATH.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xf", archive.file], { cwd: dir });
}

// Ethash needs a file of about 1 GB per epoch, and mining also prepares the next one. All nodes
// share these files, so they are generated once, one at a time.
export function makeDags() {
  mkdirSync(DAG_DIR, { recursive: true });
  for (const [epoch, block] of [[0, 1], [1, 30001]]) {
    if (readdirSync(DAG_DIR).filter((f) => f.startsWith("full-R23-") && !f.includes(".")).length > epoch) continue;
    console.log(`Generating Ethash DAG ${epoch + 1}/2 (once only, about 1 GB)`);
    execFileSync(GETH, ["makedag", String(block), DAG_DIR], { stdio: "ignore" });
  }
}

async function writeKeystore(path, wallet) {
  if (existsSync(path)) return;
  writeFileSync(path, await encryptKeystoreJson({ address: wallet.address, privateKey: wallet.privateKey }, PASSWORD), { mode: 0o600 });
}

export async function init(network) {
  for (const node of network.nodes) {
    if (existsSync(join(node.dir, "geth", "chaindata"))) continue;
    mkdirSync(join(node.dir, "keystore"), { recursive: true });
    await writeKeystore(join(node.dir, "keystore", "sealer.json"), node.sealer);
    // Listen on this machine only: no firewall prompt and no outside peer.
    writeFileSync(join(node.dir, "config.toml"), `[Node.P2P]\nListenAddr = "127.0.0.1:${node.p2pPort}"\n`);
    execFileSync(GETH, ["--datadir", node.dir, "--gcmode", "archive", "init", join(HERE, "genesis", `${network.name}.json`)], { stdio: "pipe" });
    console.log(`Initialised ${network.name} node ${node.number} (${node.actor})`);
  }
}

export async function setup() {
  await installGeth();
  console.log(execFileSync(GETH, ["version"], { encoding: "utf8" }).split("\n")[1].trim());
  makeDags();
  writeFileSync(passwordFile(), PASSWORD, { mode: 0o600 });
  const keystore = join(HOME, "keystore");
  mkdirSync(keystore, { recursive: true });
  await Promise.all(Object.entries(ACCOUNTS).map(([name, w]) => writeKeystore(join(keystore, `${name}.json`), w)));
  await Promise.all(Object.values(NETWORKS).map(init));
}

function gethArgs(network, node) {
  const common = [
    "--config", join(node.dir, "config.toml"), "--datadir", node.dir, "--identity", node.actor,
    "--networkid", network.chainId, "--nodiscover", "--nat", "none", "--nodekeyhex", node.nodeKey, "--ipcpath", node.ipc,
    "--http", "--http.addr", "127.0.0.1", "--http.port", node.httpPort, "--http.api", "eth,net,web3",
    "--http.corsdomain", "http://127.0.0.1:8000,http://localhost:8000", "--authrpc.port", node.authPort,
    // archive: every block's state is written to disk, so a killed node restarts where it stopped.
    "--syncmode", "full", "--gcmode", "archive", "--cache", "128",
    "--mine", "--miner.etherbase", node.sealer.address,
  ];
  const consensus = network.name === "pow"
    ? ["--miner.threads", "1", "--ethash.dagdir", DAG_DIR]
    // Clique needs its key to sign blocks. This account has no ether and no contract role, so
    // unlocking it does not expose the University's key.
    : ["--unlock", node.sealer.address, "--password", passwordFile(), "--allow-insecure-unlock"];
  return [...common, ...consensus].map(String);
}

export const isUp = (node) => http(node, "web3_clientVersion").then(() => true, () => false);

export function pidOf(node) {
  if (!existsSync(pidFile(node))) return null;
  const pid = Number(readFileSync(pidFile(node), "utf8"));
  try { process.kill(pid, 0); return pid; } catch { return null; }
}

export async function startNode(network, node) {
  if (await isUp(node)) return;
  if (!existsSync(join(node.dir, "geth", "chaindata"))) throw new Error("Run first: node network.js setup");
  const log = openSync(join(node.dir, "geth.log"), "a");
  const child = spawn(GETH, gethArgs(network, node), { detached: true, windowsHide: true, stdio: ["ignore", log, log] });
  child.unref();
  closeSync(log);
  writeFileSync(pidFile(node), String(child.pid));
  await waitFor(() => isUp(node), { what: `${network.name} node ${node.number} to answer (see ${join(node.dir, "geth.log")})` });
}

export async function stopNode(node) {
  // The port answering proves that the recorded PID is still our node and not a reused PID.
  const pid = (await isUp(node)) ? pidOf(node) : null;
  if (pid) {
    process.kill(pid); // Linux: clean stop. Windows: immediate kill, i.e. a crash.
    await waitFor(() => pidOf(node) === null, { what: `node ${node.number} to stop` });
    await sleep(500); // let the system release the database lock
  }
  rmSync(pidFile(node), { force: true });
}

export function enode(node) {
  const id = SigningKey.computePublicKey(`0x${node.nodeKey}`, false).slice(4); // drop 0x04
  return `enode://${id}@127.0.0.1:${node.p2pPort}?discport=0`;
}

const pairs = (groupA, groupB) => groupA.flatMap((a) => groupB.filter((b) => b !== a).map((b) => [a, b]));

// Both ends declare the link, so either one can restore it after a restart.
export async function link(groupA, groupB = groupA) {
  for (const [a, b] of pairs(groupA, groupB)) {
    await ipc(a, "admin_addPeer", enode(b));
    await ipc(b, "admin_addPeer", enode(a));
  }
}
// A peer may redial before its own side of the link is removed, so cut again until the link has
// stayed down for a full second.
export async function unlink(groupA, groupB) {
  const cut = pairs(groupA, groupB);
  const connected = async ([a, b]) => (await ipc(a, "admin_peers")).some((p) => p.enode.startsWith(enode(b).split("@")[0]));
  await waitFor(async () => {
    await Promise.all(cut.flatMap(([a, b]) => [ipc(a, "admin_removePeer", enode(b)), ipc(b, "admin_removePeer", enode(a))]));
    await sleep(1_000);
    return !(await Promise.all(cut.map(connected))).includes(true);
  }, { timeout: 30_000, what: "links to be cut" });
}
export const peerCount = async (node) => Number(await http(node, "net_peerCount"));
export const waitForPeers = (nodes, count, timeout = 90_000) => waitFor(
  async () => (await Promise.all(nodes.map(peerCount))).every((n) => n === count),
  { timeout, what: `${count} peers on each node` },
);

export async function startNetwork(network) {
  await Promise.all(network.nodes.map((node) => startNode(network, node)));
  await link(network.nodes);
  await waitForPeers(network.nodes, network.nodes.length - 1);
}
