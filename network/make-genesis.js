// Writes genesis/pow.json and genesis/poa.json. Changing them creates a different chain.
import { writeFileSync } from "node:fs";
import { ACCOUNTS, NETWORKS } from "./config.js";

export const CLIQUE_PERIOD = 5; // seconds
export const POW_DIFFICULTY = 0xc0000;

// Forks up to London, from block 0: needed by contracts compiled with evmVersion "paris".
const forks = Object.fromEntries(
  ["homestead", "eip150", "eip155", "eip158", "byzantium", "constantinople", "petersburg", "istanbul", "berlin", "london"]
    .map((fork) => [`${fork}Block`, 0]),
);
const zeros = (bytes) => "00".repeat(bytes);
const alloc = Object.fromEntries(
  Object.values(ACCOUNTS).map((a) => [a.address.slice(2).toLowerCase(), { balance: "0x3635c9adc5dea00000" }]), // 1000 ETH
);

export function genesis(name) {
  const { chainId, nodes } = NETWORKS[name];
  const signers = nodes.map((n) => n.sealer.address.slice(2).toLowerCase()).sort();
  return {
    config: { chainId, ...forks, ...(name === "pow" ? { ethash: {} } : { clique: { period: CLIQUE_PERIOD, epoch: 30000 } }) },
    nonce: "0x0",
    timestamp: "0x0",
    // Clique: 32 bytes of vanity, the sorted signer addresses, then 65 bytes for the seal.
    extraData: name === "pow" ? "0x" : `0x${zeros(32)}${signers.join("")}${zeros(65)}`,
    gasLimit: "0x1c9c380",
    difficulty: name === "pow" ? `0x${POW_DIFFICULTY.toString(16)}` : "0x1",
    alloc,
  };
}

if (process.argv[1]?.endsWith("make-genesis.js")) {
  for (const name of Object.keys(NETWORKS)) {
    writeFileSync(new URL(`genesis/${name}.json`, import.meta.url), JSON.stringify(genesis(name), null, 2) + "\n");
  }
}
