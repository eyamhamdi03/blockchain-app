import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { AbiCoder, keccak256 } from "ethers";

// Must match the leaf type used in the contract
const LEAF_TYPES = ["bytes32"];
const BYTES32 = /^0x[0-9a-f]{64}$/;

function assertHash(hash) {
  if (typeof hash !== "string" || !BYTES32.test(hash)) {
    throw new Error(`Not a lowercase bytes32 hash: ${hash}`);
  }
}

// keccak256(bytes.concat(keccak256(abi.encode(hash))))
export function computeLeaf(hash) {
  assertHash(hash);
  return keccak256(keccak256(AbiCoder.defaultAbiCoder().encode(LEAF_TYPES, [hash])));
}

export function buildTree(hashes) {
  if (hashes.length === 0) throw new Error("A batch needs at least one diploma");
  hashes.forEach(assertHash);
  if (new Set(hashes).size !== hashes.length) throw new Error("Duplicate diploma in batch");
  return StandardMerkleTree.of(hashes.map((h) => [h]), LEAF_TYPES);
}

export function createProof(tree, { batchId, hash, contractAddress = null, chainId = null }) {
  return {
    batchId,
    diplomaHash: hash,
    proof: tree.getProof([hash]),
    merkleRoot: tree.root,
    contractAddress,
    chainId,
  };
}

// Malformed input counts as invalid
export function verifyProof(root, hash, proof) {
  try {
    assertHash(hash);
    return StandardMerkleTree.verify(root, LEAF_TYPES, [hash], proof);
  } catch {
    return false;
  }
}
