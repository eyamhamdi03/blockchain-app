import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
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
const singlePdf = await readFile(new URL(`data/single/${SINGLE}.pdf`, APP));
const singleHash = await sha256Hex(singlePdf);

const root = buildTree(Object.values(hashes)).root;
if (names.some((n) => proofs[n].merkleRoot !== root)) throw new Error("The proof files do not match the PDFs");

const registry = await ethers.getContractAt("CertificateRegistry", appNetwork.contractAddress, university);
const { provider: verifierNode, registry: verifier } = await connect({ ...appNetwork, rpcUrl: appNetwork.verifierRpc });
console.log(`${appNetwork.name}: contract ${appNetwork.contractAddress}, writes to ${appNetwork.universityRpc}, reads from ${appNetwork.verifierRpc}`);

const scenarios = [];
async function record(scenario, description, expected, observed, transaction = null) {
  if (observed !== expected) throw new Error(`Scenario ${scenario}: expected ${expected}, got ${observed}`);
  const verifierBlock = await verifierNode.getBlockNumber();
  scenarios.push({ scenario, description, expected, observed, transaction, verifierBlock });
  console.log(`  -> ${observed}`);
}

async function send(label, transaction) {
  const receipt = await (await transaction).wait();
  console.log(`  ${label}: block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
  return { hash: receipt.hash, block: receipt.blockNumber, gasUsed: Number(receipt.gasUsed) };
}

async function earlierTransaction(filter) {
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

async function sendOnce(done, label, transaction, earlierEvent) {
  if (!done) return send(label, transaction());
  console.log("  already done on this chain, skipped");
  return earlierTransaction(earlierEvent);
}

const withExtraByte = (bytes) => sha256Hex(Buffer.concat([bytes, Buffer.from("\n")]));

console.log(`Scenario 1: ${SINGLE} issued alone by the University node, verified from the Verifier node`);
const issued = await sendOnce((await checkDiploma(registry, singleHash)) === "valid",
  "issue", () => registry.issue(singleHash), registry.filters.DiplomaIssued(singleHash));
await record(1, `${SINGLE}.pdf issued alone, checked without a proof`, "valid",
  await verifierStatus(singleHash, null, "valid"), issued);

console.log(`Scenario 5: class ${BATCH} issued as a batch, diploma-01 verified with its Merkle proof`);
const onChain = await registry.batchRoots(batchKey(BATCH));
if (onChain !== ethers.ZeroHash && onChain !== root) throw new Error(`Batch ${BATCH} exists with another root: ${onChain}`);
const batchIssued = await sendOnce(onChain === root,
  "issueBatch", () => registry.issueBatch(batchKey(BATCH), root), registry.filters.BatchIssued(batchKey(BATCH)));
await record(5, `diploma-01.pdf with its proof, batch root ${root}`, "valid",
  await verifierStatus(hashes["diploma-01"], proofs["diploma-01"], "valid"), batchIssued);

console.log("Scenario 2: modified PDF");
await record(2, "diploma-01.pdf plus one byte, with the proof of diploma-01", "unknown",
  await verifierStatus(await withExtraByte(pdfs["diploma-01"]), proofs["diploma-01"], "unknown"));
await record(2, `${SINGLE}.pdf plus one byte, without a proof`, "unknown",
  await verifierStatus(await withExtraByte(singlePdf), null, "unknown"));

console.log(`Scenario 3: ${REVOKED} revoked`);
const revoked = await sendOnce((await checkDiploma(registry, hashes[REVOKED], proofs[REVOKED])) === "revoked",
  "revoke", () => registry.revoke(hashes[REVOKED], "End-to-end test revocation"),
  registry.filters.DiplomaRevoked(hashes[REVOKED]));
await record(3, `${REVOKED}.pdf with its proof`, "revoked",
  await verifierStatus(hashes[REVOKED], proofs[REVOKED], "revoked"), revoked);
const others = names.filter((n) => n !== REVOKED);
let stillValid = 0;
for (const n of others) if ((await verifierStatus(hashes[n], proofs[n], "valid")) === "valid") stillValid++;
await record(3, "the other diplomas of the class", `${others.length} valid`, `${stillValid} valid`);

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
const resultsFile = new URL(`e2e-${networkName}.json`, RESULTS);
await writeFile(resultsFile, JSON.stringify({
  date: new Date().toISOString(),
  network: appNetwork.name,
  chainId: appNetwork.chainId,
  contract: appNetwork.contractAddress,
  writesTo: appNetwork.universityRpc,
  readsFrom: appNetwork.verifierRpc,
  scenarios,
}, null, 2) + "\n");
console.log(`End-to-end check passed: scenarios 1 to 6, written to ${fileURLToPath(resultsFile)}`);
