// npx hardhat run scripts/check-e2e.js --network <pow|poa>
// End-to-end check with the app's sample class: the University issues and revokes through its node,
// and every status is read back from the Verifier node with the app's own code (app/lib).
// Safe to run again: steps already done on this chain are skipped.
import { readFile } from "node:fs/promises";
import { network } from "hardhat";
import { sha256Hex } from "../../app/lib/hash.js";
import { buildTree } from "../../app/lib/merkle.js";
import { batchKey, checkDiploma, connect, readProof } from "../../app/lib/registry.js";

const BATCH = "INSAT-GL-2026";
const REVOKED = "diploma-10";
const APP = new URL("../../app/", import.meta.url);
const names = Array.from({ length: 10 }, (_, i) => `diploma-${String(i + 1).padStart(2, "0")}`);

const { ethers, networkName } = await network.create();
const [, university, unauthorized] = await ethers.getSigners();
const config = JSON.parse(await readFile(new URL("web/config.json", APP), "utf8"));
const chainId = Number((await ethers.provider.getNetwork()).chainId);
const target = config.networks.find((n) => n.chainId === chainId);
if (!target?.contractAddress) throw new Error(`No contract address for ${networkName} in app/web/config.json`);

const pdfs = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await readFile(new URL(`data/diplomas/${n}.pdf`, APP))])));
const proofText = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await readFile(new URL(`data/batches/${BATCH}/proofs/${n}.json`, APP), "utf8")])));
const hashes = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await sha256Hex(pdfs[n])])));

const root = buildTree(Object.values(hashes)).root;
const proofs = Object.fromEntries(names.map((n) => [n, readProof(proofText[n], target)]));
if (names.some((n) => proofs[n].merkleRoot !== root)) throw new Error("The proof files do not match the PDFs");

const registry = await ethers.getContractAt("CertificateRegistry", target.contractAddress, university);
const { registry: verifier } = await connect({ ...target, rpcUrl: target.verifierRpc });
console.log(`${target.name}: contract ${target.contractAddress}, writes to ${target.universityRpc}, reads from ${target.verifierRpc}`);

async function send(label, transaction) {
  const receipt = await (await transaction).wait();
  console.log(`  ${label}: block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
}

// The Verifier may be a block behind the University node.
async function expectStatus(name, expected, bytes = pdfs[name]) {
  const hash = await sha256Hex(bytes);
  const end = Date.now() + 90_000;
  let status;
  while ((status = await checkDiploma(verifier, hash, proofs[name])) !== expected && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  if (status !== expected) throw new Error(`${name}: expected ${expected}, Verifier says ${status}`);
  return status;
}

console.log("1. Unauthorized account cannot issue");
await registry.connect(unauthorized).issueBatch.staticCall(batchKey("not-allowed"), root).then(
  () => { throw new Error("issueBatch accepted an account without ISSUER_ROLE"); },
  (error) => {
    const name = error.data ? registry.interface.parseError(error.data)?.name : undefined;
    if (name !== "AccessControlUnauthorizedAccount") throw error;
    console.log(`  rejected with ${name}`);
  },
);

console.log(`2. Issue batch ${BATCH}, root ${root}`);
const onChain = await registry.batchRoots(batchKey(BATCH));
if (onChain === ethers.ZeroHash) await send("issueBatch", registry.issueBatch(batchKey(BATCH), root));
else if (onChain === root) console.log("  already issued on this chain, skipped");
else throw new Error(`Batch ${BATCH} exists with another root: ${onChain}`);
console.log(`  diploma-01 with its proof: ${await expectStatus("diploma-01", "valid")}`);

console.log(`3. Revoke ${REVOKED}`);
if ((await registry.verifyBatch(batchKey(BATCH), hashes[REVOKED], proofs[REVOKED].proof)) === 2n) {
  console.log("  already revoked on this chain, skipped");
} else {
  await send("revoke", registry.revoke(hashes[REVOKED], "End-to-end test revocation"));
}
console.log(`  ${REVOKED} with its proof: ${await expectStatus(REVOKED, "revoked")}`);

console.log("4. Modified file");
const modified = Buffer.concat([pdfs["diploma-01"], Buffer.from("\n")]);
console.log(`  diploma-01 plus one byte, with the proof of diploma-01: ${await expectStatus("diploma-01", "unknown", modified)}`);

console.log("5. Whole class from the Verifier");
for (const n of names) await expectStatus(n, n === REVOKED ? "revoked" : "valid");
console.log(`  ${names.length - 1} valid, ${REVOKED} revoked`);
console.log("End-to-end check passed");
