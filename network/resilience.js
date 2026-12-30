// node resilience.js <pow|poa> : stop/restart, disconnection, partition and (PoA) stopped signers.
// Writes a journal with the block number and hash seen by each node at every step.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, RESULTS, pickNetworks } from "./config.js";
import { isUp, link, startNetwork, startNode, stopNode, unlink, waitForPeers } from "./nodes.js";
import { blockAt, head, http, ipc, sleep, waitFor, waitForSameHead } from "./rpc.js";
import { nextNonce, receipt, sendTransfer } from "./tx.js";

const LONG = { timeout: 300_000 };
const [network] = pickNetworks(process.argv[2]);
const { nodes } = network;
const [university, ministry, verifier] = nodes;
const POA = network.name === "poa";
const tests = [];
let current;
const started = Date.now();

const say = (text) => {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  current.steps.push({ seconds: Number(seconds), text });
  console.log(`[${seconds.padStart(6)} s] ${text}`);
};
const test = async (name, run) => {
  current = { name, steps: [], facts: {} };
  tests.push(current);
  console.log(`\n### ${network.label}: ${name}`);
  await run(current.facts);
};

async function observe(label) {
  const states = await Promise.all(nodes.map(async (node) => {
    if (!(await isUp(node))) return { actor: node.actor, state: "stopped" };
    const [h, peers, pool] = await Promise.all([head(node), http(node, "net_peerCount"), ipc(node, "txpool_status")]);
    return { actor: node.actor, block: h.number, hash: h.hash, peers: Number(peers), pending: Number(pool.pending) + Number(pool.queued) };
  }));
  say(label);
  current.steps.at(-1).nodes = states;
  for (const s of states) console.log(`           ${s.actor.padEnd(10)} ${s.state ?? `block ${s.block} ${s.hash.slice(0, 14)} peers ${s.peers} pending ${s.pending}`}`);
  return states;
}
const mined = (node, hash) => waitFor(() => receipt(node, hash), { ...LONG, what: `transaction ${hash} on ${node.actor}` });
const advance = async (node, count) => {
  const from = (await head(node)).number;
  await waitFor(async () => (await head(node)).number >= from + count, { ...LONG, what: `${count} new blocks on ${node.actor}` });
};
const agree = () => waitForSameHead(nodes, LONG);

// Compares the blocks a node had before with what is now canonical at the same heights.
async function reorg(node, before, forkPoint) {
  const now = await Promise.all(before.map((b) => blockAt(node, b.number)));
  const replaced = before.filter((b, i) => b.hash !== now[i]?.hash);
  return { actor: node.actor, blocksReplaced: replaced.length, fromBlock: replaced[0]?.number ?? null, forkPoint };
}
const chain = async (node, from) => {
  const to = (await head(node)).number;
  const blocks = await Promise.all(Array.from({ length: to - from + 1 }, (_, i) => blockAt(node, from + i)));
  return blocks.map((b) => ({ number: Number(b.number), hash: b.hash }));
};

await startNetwork(network);
await agree();

// Height of each node every second, for the figure (null = the node does not answer).
const samples = [];
const sampler = setInterval(async () => {
  const seconds = (Date.now() - started) / 1000;
  const heights = await Promise.all(nodes.map((node) => head(node).then((h) => h.number, () => null)));
  samples.push({ seconds, heights });
}, 1_000);

await test("node stopped then restarted", async (facts) => {
  await observe("Before: three nodes synchronized");
  await stopNode(verifier);
  say("Verifier stopped (process killed)");
  const hash = await sendTransfer(network, university, await nextNonce(university));
  const { blockNumber } = await mined(university, hash);
  await advance(university, 3);
  await observe(`While stopped: transaction ${hash.slice(0, 14)} mined in block ${Number(blockNumber)}`);
  const restart = Date.now();
  await startNode(network, verifier);
  facts.blockAtRestart = (await head(verifier)).number;
  await link([verifier], [university, ministry]);
  await agree();
  facts.resyncSeconds = (Date.now() - restart) / 1000;
  await observe("Restarted, linked again and synchronized");
  facts.missedTransactionVisible = (await mined(verifier, hash)).blockNumber === blockNumber;
  await waitForPeers(nodes, 2);
});

await test("node disconnected for a short time", async (facts) => {
  await unlink([ministry], [university, verifier]);
  await waitForPeers([ministry], 0);
  const forkPoint = (await head(ministry)).number;
  say(`Ministry isolated around block ${forkPoint}, still running`);
  await sleep(20_000);
  const before = await chain(ministry, forkPoint);
  await observe("After 20 s of isolation");
  const reconnect = Date.now();
  await link([ministry], [university, verifier]);
  await agree();
  facts.convergenceSeconds = (Date.now() - reconnect) / 1000;
  await observe("Reconnected and synchronized");
  facts.reorganization = await reorg(ministry, before, forkPoint);
  await waitForPeers(nodes, 2);
});

await test("network partition with conflicting transactions", async (facts) => {
  await unlink([verifier], [university, ministry]);
  await waitForPeers([verifier], 0);
  const forkPoint = (await head(university)).number;
  say(`Partition {University, Ministry} | {Verifier} around block ${forkPoint}`);
  // Same account and same nonce on both sides: only one of the two can survive.
  const nonce = await nextNonce(university);
  const majorityTx = await sendTransfer(network, university, nonce, ACCOUNTS.unauthorized.address);
  const minorityTx = await sendTransfer(network, verifier, nonce, ACCOUNTS.deployer.address);
  await mined(university, majorityTx);
  const minorityReceipt = await waitFor(() => receipt(verifier, minorityTx), { timeout: 40_000, what: "minority" }).catch(() => null);
  facts.minorityTransactionMinedDuringPartition = Boolean(minorityReceipt);
  // The side with the most accumulated difficulty wins; wait until the majority is really ahead.
  await waitFor(async () => (await head(university)).number >= (await head(verifier)).number + 2, { ...LONG, what: "majority ahead" });
  const [beforeA, beforeB] = [await chain(university, forkPoint), await chain(verifier, forkPoint)];
  await observe(`Partitioned. Conflicting transactions: majority ${majorityTx.slice(0, 14)}, minority ${minorityTx.slice(0, 14)}`);
  const reconnect = Date.now();
  await link([verifier], [university, ministry]);
  await agree();
  facts.convergenceSeconds = (Date.now() - reconnect) / 1000;
  await observe("Reconnected and synchronized");
  facts.reorganizations = [await reorg(university, beforeA, forkPoint), await reorg(verifier, beforeB, forkPoint)];
  facts.majorityTransactionKept = Boolean(await receipt(verifier, majorityTx));
  facts.minorityTransactionKept = Boolean(await receipt(verifier, minorityTx));
  await waitForPeers(nodes, 2);
});

if (POA) await test("Clique signers stopped", async (facts) => {
  const interval = async (node, count) => {
    const last = await head(node);
    const first = await blockAt(node, last.number - count);
    return (last.timestamp - Number(first.timestamp)) / count;
  };
  await stopNode(ministry);
  say("1 signer of 3 stopped (Ministry)");
  await advance(university, 6);
  facts.blockTimeWithTwoSigners = await interval(university, 5);
  await observe(`2 signers left: blocks continue, ${facts.blockTimeWithTwoSigners} s on average over 5 blocks`);
  await stopNode(verifier);
  say("2 signers of 3 stopped (Ministry, Verifier)");
  await sleep(8_000); // the last signer may still sign one block
  const frozen = (await head(university)).number;
  const hash = await sendTransfer(network, university, await nextNonce(university));
  await sleep(25_000);
  facts.blocksWithOneSignerIn25s = (await head(university)).number - frozen;
  facts.transactionMinedWithOneSigner = Boolean(await receipt(university, hash));
  await observe("1 signer left: 25 s of observation");
  const restart = Date.now();
  await Promise.all([startNode(network, ministry), startNode(network, verifier)]);
  await link(nodes);
  await mined(university, hash);
  facts.recoverySeconds = (Date.now() - restart) / 1000;
  await agree();
  await observe("Signers restarted: the pending transaction is mined");
  await waitForPeers(nodes, 2);
});

clearInterval(sampler);
mkdirSync(RESULTS, { recursive: true });
writeFileSync(join(RESULTS, `resilience-${network.name}.json`), JSON.stringify({ date: new Date(started).toISOString(), network: network.label, tests, samples: samples.sort((a, b) => a.seconds - b.seconds) }, null, 2) + "\n");
console.log("\n" + JSON.stringify(Object.fromEntries(tests.map((t) => [t.name, t.facts])), null, 2));
