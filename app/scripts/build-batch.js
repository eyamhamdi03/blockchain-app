// Usage: npm run batch -- [--batch-id ID] [--input DIR] [--contract 0x...] [--chain-id N]
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getAddress } from "ethers";
import { sha256Hex } from "../lib/hash.js";
import { buildTree, createProof } from "../lib/merkle.js";

const DATA = join(import.meta.dirname, "../data");
const { values: args } = parseArgs({
  options: {
    "batch-id": { type: "string", default: "INSAT-GL-2026" },
    input: { type: "string", default: join(DATA, "diplomas") },
    contract: { type: "string" },
    "chain-id": { type: "string" },
  },
});

const batchId = args["batch-id"];
// Used as a folder name
if (!/^[A-Za-z0-9_-]+$/.test(batchId)) throw new Error("Batch ID: letters, digits, - and _ only");
const contractAddress = args.contract ? getAddress(args.contract) : null;
const chainId = args["chain-id"] ? Number(args["chain-id"]) : null;
if (chainId !== null && !(Number.isSafeInteger(chainId) && chainId > 0)) {
  throw new Error("Chain ID must be a positive integer");
}

const files = (await readdir(args.input)).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
const hashes = [];
for (const file of files) hashes.push(await sha256Hex(await readFile(join(args.input, file))));

const tree = buildTree(hashes);

// Replace proofs from an earlier run
const out = join(DATA, "batches", batchId);
const proofsDir = join(out, "proofs");
await rm(proofsDir, { recursive: true, force: true });
await mkdir(proofsDir, { recursive: true });
const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");
await writeJson(join(out, "tree.json"), tree.dump());
for (const [i, file] of files.entries()) {
  const proof = createProof(tree, { batchId, hash: hashes[i], contractAddress, chainId });
  await writeJson(join(proofsDir, file.replace(/\.pdf$/i, ".json")), proof);
  console.log(`${file}  ${hashes[i]}`);
}
console.log(`\nBatch ${batchId}: ${files.length} diplomas\nMerkle root: ${tree.root}`);
