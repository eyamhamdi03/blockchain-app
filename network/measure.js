// node measure.js <pow|poa> [--blocks 100] : block time, confirmation delay and CPU load.
// Measure one network at a time, with the other one stopped, otherwise the CPU figures are mixed.
import { cpus, totalmem, version as osVersion } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { GETH_VERSION, NETWORKS, RESULTS, pickNetworks } from "./config.js";
import { sampleCpu } from "./cpu.js";
import { CLIQUE_PERIOD, POW_DIFFICULTY } from "./make-genesis.js";
import { isUp, pidOf } from "./nodes.js";
import { blockAt, head, http, ipc, sleep, waitFor } from "./rpc.js";
import { summary } from "./stats.js";
import { nextNonce, receipt, sendTransfer } from "./tx.js";

const TRANSACTIONS = 20;
const WINDOW = 60_000; // transactions are sent at random times inside this window

async function confirmations(network) {
  const [university, , verifier] = network.nodes;
  const first = await nextNonce(university);
  // Random times: always sending just after a block would bias the delay, above all with a fixed period.
  const times = Array.from({ length: TRANSACTIONS }, () => Math.random() * WINDOW).sort((a, b) => a - b);
  const start = performance.now();
  return Promise.all(times.map(async (time, i) => {
    await sleep(time - (performance.now() - start));
    const sent = performance.now();
    const hash = await sendTransfer(network, university, first + i);
    const seenOn = async (node) => {
      const found = await waitFor(() => receipt(node, hash), { timeout: 300_000, every: 50, what: `receipt of ${hash}` });
      return { block: Number(found.blockNumber), seconds: (performance.now() - sent) / 1000 };
    };
    const [onUniversity, onVerifier] = await Promise.all([seenOn(university), seenOn(verifier)]);
    return { hash, block: onUniversity.block, university: onUniversity.seconds, verifier: onVerifier.seconds };
  }));
}

// Block 1 is skipped: its interval starts at the genesis timestamp, which is 0.
async function blockTimes(network, wanted) {
  const node = network.nodes[0];
  const last = (await head(node)).number;
  const first = Math.max(1, last - wanted);
  const blocks = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => blockAt(node, first + i)));
  const intervals = blocks.slice(1).map((b, i) => Number(b.timestamp) - Number(blocks[i].timestamp));
  const producers = {};
  for (const block of blocks.slice(1)) {
    const address = network.name === "poa" ? await ipc(node, "clique_getSigner", block.hash) : block.miner;
    const actor = network.nodes.find((n) => n.sealer.address.toLowerCase() === address.toLowerCase())?.actor ?? address;
    producers[actor] = (producers[actor] ?? 0) + 1;
  }
  return {
    firstBlock: first + 1, lastBlock: last, intervals, producers,
    uncles: blocks.slice(1).reduce((n, b) => n + b.uncles.length, 0),
    difficulty: { first: Number(blocks[1].difficulty), last: Number(blocks.at(-1).difficulty) },
  };
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { blocks: { type: "string", default: "100" } } });
const [network] = pickNetworks(positionals[0]);
for (const other of Object.values(NETWORKS)) {
  if (other !== network && (await isUp(other.nodes[0]))) throw new Error(`Stop the other network first: node network.js stop ${other.name}`);
}

const [cpu, delays] = await Promise.all([sampleCpu(network.nodes.map(pidOf)), confirmations(network)]);
const blocks = await blockTimes(network, Number(values.blocks));
// Geth reports 0 for eth_hashrate when metrics are off, so the total is deduced from the blocks.
const hashrate = network.name === "pow" ? Math.round(blocks.difficulty.last / summary(blocks.intervals).mean) : null;

const report = {
  date: new Date().toISOString(),
  conditions: {
    network: network.label, geth: GETH_VERSION, os: osVersion(), cpu: cpus()[0].model.trim(), logicalCores: cpus().length,
    ramGB: Math.round(totalmem() / 2 ** 30),
    ...(network.name === "pow" ? { genesisDifficulty: POW_DIFFICULTY, minerThreadsPerNode: 1, estimatedTotalHashrate: hashrate } : { cliquePeriod: CLIQUE_PERIOD }),
  },
  summary: {
    blockTimeSeconds: summary(blocks.intervals),
    confirmationSecondsUniversity: summary(delays.map((d) => d.university)),
    confirmationSecondsVerifier: summary(delays.map((d) => d.verifier)),
    distinctBlocksUsed: new Set(delays.map((d) => d.block)).size,
    cpuPercentOfOneCore: Object.fromEntries(network.nodes.map((n, i) => [n.actor, summary(cpu[i])])),
  },
  raw: { blocks, transactions: delays, cpuPercentOfOneCore: cpu },
};
mkdirSync(RESULTS, { recursive: true });
writeFileSync(join(RESULTS, `measures-${network.name}.json`), JSON.stringify(report, null, 2) + "\n");
const s = report.summary;
console.log(network.label, "- producers:", blocks.producers, "uncles:", blocks.uncles);
console.table({
  "block time (s)": s.blockTimeSeconds,
  "confirmation, University (s)": s.confirmationSecondsUniversity,
  "confirmation, Verifier (s)": s.confirmationSecondsVerifier,
  ...Object.fromEntries(Object.entries(s.cpuPercentOfOneCore).map(([actor, v]) => [`CPU ${actor} (% of a core)`, v])),
});
