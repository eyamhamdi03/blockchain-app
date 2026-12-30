import assert from "node:assert/strict";
import { test } from "node:test";
import { sha256Hex } from "../lib/hash.js";
import { buildTree, computeLeaf, createProof, verifyProof } from "../lib/merkle.js";

const bytes = (text) => new TextEncoder().encode(text);
const hashes = await Promise.all(Array.from({ length: 10 }, (_, i) => sha256Hex(bytes(`diploma ${i}`))));
const tree = buildTree(hashes);

test("SHA-256 matches the standard 'abc' vector", async () => {
  assert.equal(
    await sha256Hex(bytes("abc")),
    "0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("our leaf formula matches the library", () => {
  for (const hash of hashes) assert.equal(computeLeaf(hash), tree.leafHash([hash]));
});

test("all 10 proofs are valid", () => {
  for (const hash of hashes) {
    const p = createProof(tree, { batchId: "TEST", hash });
    assert.equal(p.merkleRoot, tree.root);
    assert.ok(verifyProof(p.merkleRoot, p.diplomaHash, p.proof));
  }
});

test("a batch of one works with an empty proof", () => {
  const single = buildTree([hashes[0]]);
  assert.deepEqual(single.getProof([hashes[0]]), []);
  assert.ok(verifyProof(single.root, hashes[0], []));
});

test("a document changed by one byte is rejected", async () => {
  const changed = bytes("diploma 0");
  changed[0] ^= 1;
  assert.equal(verifyProof(tree.root, await sha256Hex(changed), tree.getProof([hashes[0]])), false);
});

test("a modified, truncated or malformed proof is rejected", () => {
  const proof = tree.getProof([hashes[0]]);
  assert.equal(verifyProof(tree.root, hashes[0], [hashes[5], ...proof.slice(1)]), false);
  assert.equal(verifyProof(tree.root, hashes[0], proof.slice(1)), false);
  assert.equal(verifyProof(tree.root, hashes[0], ["not a hash"]), false);
  assert.equal(verifyProof(tree.root, hashes[0], undefined), false);
});

test("a wrong root is rejected", () => {
  const other = buildTree(hashes.slice(0, 5));
  assert.equal(verifyProof(other.root, hashes[0], tree.getProof([hashes[0]])), false);
});

test("empty, duplicate and malformed batches are refused", () => {
  assert.throws(() => buildTree([]), /at least one/);
  assert.throws(() => buildTree([hashes[0], hashes[0]]), /Duplicate/);
  assert.throws(() => buildTree(["0x1234"]), /bytes32/);
});
