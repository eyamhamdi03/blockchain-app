// Shared definition of the two private networks. Everything else reads this file.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HDNodeWallet, Mnemonic } from "ethers";

export const WINDOWS = process.platform === "win32";
export const HERE = fileURLToPath(new URL(".", import.meta.url));
export const RESULTS = join(HERE, "..", "results", "network");

// Node data stays out of the repository (and out of OneDrive, which would try to sync it).
export const HOME = process.env.BLOCKCHAIN_TP_HOME
  ?? (WINDOWS ? join(process.env.LOCALAPPDATA, "blockchain-tp") : join(homedir(), ".blockchain-tp"));

// Last Geth release line supporting both Ethash and Clique.
export const GETH_VERSION = "1.11.6-ea9e62ca";
export const GETH_ARCHIVES = {
  win32: { file: `geth-windows-amd64-${GETH_VERSION}.zip`, sha256: "8dca2c3e24d14f23b7286bf5742bd78969e6c02b7acdd3e16ae58d8a03050dc6" },
  linux: { file: `geth-linux-amd64-${GETH_VERSION}.tar.gz`, sha256: "68abe17b0df70a64c4507f3ed37f6ac24e69ae116cedc43d3d290a006235942f" },
};
export const GETH = process.env.GETH ?? join(HOME, "dl", `geth-${WINDOWS ? "windows" : "linux"}-amd64-${GETH_VERSION}`, WINDOWS ? "geth.exe" : "geth");
export const DAG_DIR = join(HOME, "ethash");

// TEST KEYS ONLY: this is Hardhat's published default mnemonic, known to everyone. It gives the
// whole team the same accounts without putting a real secret in Git.
const MNEMONIC = Mnemonic.fromPhrase("test test test test test test test test test test test junk");
const wallet = (index) => HDNodeWallet.fromMnemonic(MNEMONIC, `m/44'/60'/0'/0/${index}`);
export const PASSWORD = "tp-blockchain";
export const ACCOUNTS = {
  deployer: wallet(0), // ADMIN
  university: wallet(1), // ISSUER
  unauthorized: wallet(2), // validation scenario 4
  load: wallet(6), // sends the measurement transactions
};

const ACTORS = ["university", "ministry", "verifier"];
const makeNodes = (network, http, p2p) => ACTORS.map((actor, i) => ({
  network,
  number: i + 1,
  actor,
  httpPort: http + i,
  p2pPort: p2p + i,
  authPort: http + 500 + i,
  url: `http://127.0.0.1:${http + i}`,
  dir: join(HOME, network, `node${i + 1}`),
  ipc: WINDOWS ? `\\\\.\\pipe\\blockchain-tp-${network}-${i + 1}` : join(HOME, network, `node${i + 1}`, "geth.ipc"),
  sealer: wallet(3 + i), // receives PoW rewards / signs Clique blocks; has no role in the contract
  nodeKey: wallet(10 + i).privateKey.slice(2), // P2P identity
}));

export const NETWORKS = {
  pow: { name: "pow", label: "PoW (Ethash)", chainId: 42, nodes: makeNodes("pow", 8042, 30303) },
  poa: { name: "poa", label: "PoA (Clique)", chainId: 43, nodes: makeNodes("poa", 8142, 30313) },
};

export function pickNetworks(name) {
  if (name === "all") return Object.values(NETWORKS);
  if (!NETWORKS[name]) throw new Error(`Unknown network "${name}": use pow, poa or all`);
  return [NETWORKS[name]];
}
