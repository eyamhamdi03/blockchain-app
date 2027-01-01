// npx hardhat run scripts/measure-gas.js : measures gasUsed on Hardhat's simulated London chain
// and writes results/contract/gas.json and gas-table.md.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { network } from "hardhat";
import config from "../hardhat.config.js";

const SIZES = [1, 10, 50, 100];
const REVOKE_REASON = "Diplome annule par le jury";
const RESULTS = new URL("../../results/contract/", import.meta.url);

const connection = await network.create();
const { ethers } = connection;
const [deployer, university] = await ethers.getSigners();

const diplomaHash = (label) => ethers.sha256(ethers.toUtf8Bytes(label));
const gasUsed = async (tx) => Number((await (await tx).wait()).gasUsed);
const sum = (values) => values.reduce((a, b) => a + b, 0);
const stats = (values) => ({ min: Math.min(...values), max: Math.max(...values), mean: sum(values) / values.length });

// A new contract for every scenario, so no measurement sees storage written by another one
async function deploy() {
  const registry = await ethers.deployContract("CertificateRegistry", [university.address]);
  const deployGas = Number((await registry.deploymentTransaction().wait()).gasUsed);
  return { registry, asIssuer: registry.connect(university), deployGas };
}

async function single(size) {
  const { asIssuer } = await deploy();
  const perTx = [];
  for (let i = 0; i < size; i++) perTx.push(await gasUsed(asIssuer.issue(diplomaHash(`single-${size}-${i}`))));
  return { diplomas: size, transactions: size, totalGas: sum(perTx), gasPerDiploma: sum(perTx) / size, perTransaction: stats(perTx) };
}

async function batch(size) {
  const { registry, asIssuer } = await deploy();
  const hashes = Array.from({ length: size }, (_, i) => diplomaHash(`batch-${size}-${i}`));
  const tree = StandardMerkleTree.of(hashes.map((h) => [h]), ["bytes32"]);
  const batchId = ethers.id(`INSAT-GL-GAS-${size}`);
  const totalGas = await gasUsed(asIssuer.issueBatch(batchId, tree.root));

  // Every diploma of the batch, since the proof length depends on the leaf's place in the tree
  const verifyGas = [];
  const proofLengths = [];
  for (const [i, [hash]] of tree.entries()) {
    const proof = tree.getProof(i);
    proofLengths.push(proof.length);
    verifyGas.push(Number(await registry.verifyBatch.estimateGas(batchId, hash, proof)));
  }
  return {
    diplomas: size,
    transactions: 1,
    totalGas,
    gasPerDiploma: totalGas / size,
    verifyBatchEstimate: { ...stats(verifyGas), proofLength: stats(proofLengths) },
  };
}

async function reference() {
  const { registry, asIssuer, deployGas } = await deploy();
  const hash = diplomaHash("reference");
  await (await asIssuer.issue(hash)).wait();
  const verifyValid = Number(await registry.verify.estimateGas(hash));
  const verifyUnknown = Number(await registry.verify.estimateGas(diplomaHash("never-issued")));
  const revoke = await gasUsed(asIssuer.revoke(hash, REVOKE_REASON));
  const verifyRevoked = Number(await registry.verify.estimateGas(hash));
  return {
    deploy: deployGas,
    revoke: { gasUsed: revoke, reasonBytes: Buffer.byteLength(REVOKE_REASON) },
    verifyEstimate: { valid: verifyValid, revoked: verifyRevoked, unknown: verifyUnknown },
  };
}

const packageVersion = async (name) =>
  JSON.parse(await readFile(new URL(`../node_modules/${name}/package.json`, import.meta.url), "utf8")).version;

const { settings } = config.solidity;
const result = {
  date: new Date().toISOString(),
  conditions: {
    network: `Hardhat ${connection.networkConfig.type}`,
    hardfork: connection.networkConfig.hardfork,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    hardhat: await packageVersion("hardhat"),
    solc: config.solidity.version,
    evmVersion: settings.evmVersion,
    optimizerRuns: settings.optimizer.enabled ? settings.optimizer.runs : null,
    openzeppelinContracts: await packageVersion("@openzeppelin/contracts"),
    merkleTree: await packageVersion("@openzeppelin/merkle-tree"),
    node: process.version,
    issuer: university.address,
    deployer: deployer.address,
    notes: [
      "gasUsed comes from transaction receipts; each scenario uses a newly deployed contract.",
      "verify and verifyBatch are view functions: the values are eth_estimateGas of a transaction calling them, including the 21000 base cost. A verifier's eth_call costs nothing.",
      "The Merkle tree is built off-chain with StandardMerkleTree, leaf type bytes32, as in app/lib/merkle.js.",
    ],
  },
  single: [],
  batch: [],
  reference: await reference(),
};
for (const size of SIZES) {
  result.single.push(await single(size));
  result.batch.push(await batch(size));
}

const n = (x) => Math.round(x).toLocaleString("fr-FR").replace(/\s/g, " ");
const table = [
  "| Diplômes | Un par un : transactions | Un par un : gas total | Un par un : gas par diplôme | Lot Merkle : gas total | Lot Merkle : gas par diplôme | Économie |",
  "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...SIZES.map((size, i) => {
    const s = result.single[i];
    const b = result.batch[i];
    const saving = `${((1 - b.totalGas / s.totalGas) * 100).toFixed(1).replace(".", ",")} %`;
    return `| ${size} | ${s.transactions} | ${n(s.totalGas)} | ${n(s.gasPerDiploma)} | ${n(b.totalGas)} | ${n(b.gasPerDiploma)} | ${saving} |`;
  }),
  "",
  "| Opération de référence | Gas |",
  "| --- | ---: |",
  `| Déploiement du contrat | ${n(result.reference.deploy)} |`,
  `| \`revoke\` (motif de ${result.reference.revoke.reasonBytes} octets) | ${n(result.reference.revoke.gasUsed)} |`,
  `| \`verify\` (estimateGas, diplôme valide) | ${n(result.reference.verifyEstimate.valid)} |`,
  ...SIZES.map((size, i) => {
    const v = result.batch[i].verifyBatchEstimate;
    const proof = v.proofLength.min === v.proofLength.max ? v.proofLength.min : `${v.proofLength.min} à ${v.proofLength.max}`;
    const gas = v.min === v.max ? n(v.min) : `${n(v.min)} à ${n(v.max)}`;
    return `| \`verifyBatch\` (estimateGas, lot de ${size}, preuve de ${proof} nœud${v.proofLength.max > 1 ? "s" : ""}) | ${gas} |`;
  }),
  "",
  `Mesuré le ${result.date.slice(0, 10)} : Hardhat ${result.conditions.hardhat}, réseau simulé (hardfork ${result.conditions.hardfork}), solc ${result.conditions.solc}, evmVersion ${result.conditions.evmVersion}, optimiseur ${result.conditions.optimizerRuns} runs.`,
  "",
].join("\n");

await mkdir(RESULTS, { recursive: true });
await writeFile(new URL("gas.json", RESULTS), `${JSON.stringify(result, null, 2)}\n`);
await writeFile(new URL("gas-table.md", RESULTS), table);
console.log(table);
console.log(`Written to ${fileURLToPath(RESULTS)}`);
