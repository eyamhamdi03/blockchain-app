// Usage: npm run verify -- diploma.pdf proof.json
// Offline check: uses the root from the JSON file, not the one on the blockchain
import { readFile } from "node:fs/promises";
import { sha256Hex } from "../lib/hash.js";
import { verifyProof } from "../lib/merkle.js";

const [pdfPath, proofPath] = process.argv.slice(2);
if (!pdfPath || !proofPath) {
  console.error("Usage: npm run verify -- diploma.pdf proof.json");
  process.exit(2);
}

const hash = await sha256Hex(await readFile(pdfPath));
const { merkleRoot, proof } = JSON.parse(await readFile(proofPath, "utf8"));
const valid = verifyProof(merkleRoot, hash, proof);
console.log(`PDF SHA-256: ${hash}`);
console.log(valid ? "VALID: the PDF matches this proof and root" : "INVALID: the PDF does not match this proof");
process.exitCode = valid ? 0 : 1;
