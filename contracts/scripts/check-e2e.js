import { mkdir, readFile, writeFile } from "node:fs/promises";
import { network } from "hardhat";
import { sha256Hex } from "../../app/lib/hash.js";
import { buildTree } from "../../app/lib/merkle.js";
import { batchKey, checkDiploma, connect, readProof } from "../../app/lib/registry.js";
import { readAppNetwork } from "./app-config.js";

const BATCH = "INSAT-GL-2026";
const REVOKED = "diploma-10";
const SINGLE = "diploma-11";
const APP = new URL("../../app/", import.meta.url);
const RESULTS = new URL("../../results/validation/", import.meta.url);
const names = Array.from({ length: 10 }, (_, i) => `diploma-${String(i + 1).padStart(2, "0")}`);
const byName = async (read) => Object.fromEntries(await Promise.all(names.map(async (n) => [n, await read(n)])));

const { ethers, networkName } = await network.create();
const [, university, unauthorized] = await ethers.getSigners();
const { appNetwork } = await readAppNetwork(ethers.provider);
if (!appNetwork.contractAddress) throw new Error(`No contract address for ${networkName} in app/web/config.json`);

const pdfs = await byName((n) => readFile(new URL(`data/diplomas/${n}.pdf`, APP)));
const hashes = await byName((n) => sha256Hex(pdfs[n]));
const proofs = await byName(async (n) => readProof(await readFile(new URL(`data/batches/${BATCH}/proofs/${n}.json`, APP), "utf8"), appNetwork));
const singleHash = await sha256Hex(await readFile(new URL(`data/single/${SINGLE}.pdf`, APP)));

const root = buildTree(Object.values(hashes)).root;
if (names.some((n) => proofs[n].merkleRoot !== root)) throw new Error("The proof files do not match the PDFs");

const registry = await ethers.getContractAt("CertificateRegistry", appNetwork.contractAddress, university);
const { provider: verifierNode, registry: verifier } = await connect({ ...appNetwork, rpcUrl: appNetwork.verifierRpc });
console.log(`${appNetwork.name}: contract ${appNetwork.contractAddress}, writes to ${appNetwork.universityRpc}, reads from ${appNetwork.verifierRpc}`);

const scenarios = [];
async function record(scenario, description, expected, observed, transaction = null) {
  if (observed !== expected) throw new Error(`Scenario ${scenario}: expected ${expected}, got ${observed}`);
  scenarios.push({ scenario, description, expected, observed, transaction, verifierBlock: await verifierNode.getBlockNumber() });
  console.log(`  -> ${observed}`);
}

async function send(label, transaction) {
  const receipt = await (await transaction).wait();
  console.log(`  ${label}: block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
  return { hash: receipt.hash, block: receipt.blockNumber, gasUsed: Number(receipt.gasUsed) };
}

// For a step done by an earlier run: the transaction that did it, from the contract's events.
async function earlier(filter) {
  const [event] = await registry.queryFilter(filter, 0);
  if (!event) return null;
  const receipt = await event.getTransactionReceipt();
  return { hash: receipt.hash, block: receipt.blockNumber, gasUsed: Number(receipt.gasUsed), earlierRun: true };
}

// The Verifier may be a block behind the University node.
async function verifierStatus(hash, proof, expected) {
  const end = Date.now() + 90_000;
  let status;
  while ((status = await checkDiploma(verifier, hash, proof)) !== expected && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return status;
}

console.log(`Scenario 1: ${SINGLE} issued alone by the University node, verified from the Verifier node`);
let transaction = null;
if ((await checkDiploma(registry, singleHash)) === "valid") {
  console.log("  already issued on this chain, skipped");
  transaction = await earlier(registry.filters.DiplomaIssued(singleHash));
} else transaction = await send("issue", registry.issue(singleHash));
await record(1, `${SINGLE}.pdf issued alone, checked without a proof`, "valid", await verifierStatus(singleHash, null, "valid"), transaction);

console.log(`Scenario 5: class ${BATCH} issued as a batch, diploma-01 verified with its Merkle proof`);
transaction = null;
const onChain = await registry.batchRoots(batchKey(BATCH));
if (onChain === ethers.ZeroHash) transaction = await send("issueBatch", registry.issueBatch(batchKey(BATCH), root));
else if (onChain === root) {
  console.log("  already issued on this chain, skipped");
  transaction = await earlier(registry.filters.BatchIssued(batchKey(BATCH)));
} else throw new Error(`Batch ${BATCH} exists with another root: ${onChain}`);
await record(5, `diploma-01.pdf with its proof, batch root ${root}`, "valid",
  await verifierStatus(hashes["diploma-01"], proofs["diploma-01"], "valid"), transaction);

console.log("Scenario 2: modified PDF");
const modified = await sha256Hex(Buffer.concat([pdfs["diploma-01"], Buffer.from("\n")]));
await record(2, "diploma-01.pdf plus one byte, with the proof of diploma-01", "unknown",
  await verifierStatus(modified, proofs["diploma-01"], "unknown"));
await record(2, `${SINGLE}.pdf plus one byte, without a proof`, "unknown",
  await verifierStatus(await sha256Hex(Buffer.concat([await readFile(new URL(`data/single/${SINGLE}.pdf`, APP)), Buffer.from("\n")])), null, "unknown"));

console.log(`Scenario 3: ${REVOKED} revoked`);
transaction = null;
if ((await checkDiploma(registry, hashes[REVOKED], proofs[REVOKED])) === "revoked") {
  console.log("  already revoked on this chain, skipped");
  transaction = await earlier(registry.filters.DiplomaRevoked(hashes[REVOKED]));
} else transaction = await send("revoke", registry.revoke(hashes[REVOKED], "End-to-end test revocation"));
await record(3, `${REVOKED}.pdf with its proof`, "revoked", await verifierStatus(hashes[REVOKED], proofs[REVOKED], "revoked"), transaction);
const others = [];
for (const n of names.filter((n) => n !== REVOKED)) others.push(await verifierStatus(hashes[n], proofs[n], "valid"));
await record(3, "the 9 other diplomas of the class", "valid", others.every((s) => s === "valid") ? "valid" : others.join(","));

console.log("Scenario 4: an account without ISSUER_ROLE cannot issue");
const refusal = await registry.connect(unauthorized).issue.staticCall(ethers.id("not-allowed")).then(
  () => "accepted",
  (error) => (error.data ? registry.interface.parseError(error.data)?.name : undefined) ?? error.message,
);
await record(4, `issue() from ${unauthorized.address}`, "AccessControlUnauthorizedAccount", refusal);

console.log("Scenario 6: modified Merkle proof");
const proof = proofs["diploma-02"];
const tampered = { ...proof, proof: [ethers.id("tampered"), ...proof.proof.slice(1)] };
await record(6, "diploma-02.pdf with the first proof hash replaced", "unknown",
  await verifierStatus(hashes["diploma-02"], tampered, "unknown"));
await record(6, "diploma-02.pdf with the proof of diploma-03", "unknown",
  await verifierStatus(hashes["diploma-02"], proofs["diploma-03"], "unknown"));

await mkdir(RESULTS, { recursive: true });
const file = new URL(`e2e-${networkName}.json`, RESULTS);
await writeFile(file, JSON.stringify({
  date: new Date().toISOString(),
  network: appNetwork.name,
  chainId: appNetwork.chainId,
  contract: appNetwork.contractAddress,
  writesTo: appNetwork.universityRpc,
  readsFrom: appNetwork.verifierRpc,
  scenarios,
}, null, 2) + "\n");
console.log(`End-to-end check passed: scenarios 1 to 6, written to results/validation/e2e-${networkName}.json`);
