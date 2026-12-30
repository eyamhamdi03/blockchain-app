import { Contract, FetchRequest, JsonRpcProvider, Network, id } from "ethers";

export const ABI = [
  "function issue(bytes32 hash)",
  "function issueBatch(bytes32 batchId, bytes32 root)",
  "function revoke(bytes32 hash, string reason)",
  "function verify(bytes32 hash) view returns (uint8)",
  "function verifyBatch(bytes32 batchId, bytes32 hash, bytes32[] proof) view returns (uint8)",
];
const STATUS = ["unknown", "valid", "revoked"]; // index = value returned by the contract

const BYTES32 = /^0x[0-9a-f]{64}$/i;

// Batch label -> bytes32
export const batchKey = (label) => id(label);

export async function connect({ rpcUrl, chainId, contractAddress }) {
  if (!chainId || !contractAddress) {
    throw new Error("This network has no contract yet: fill in web/config.json after deployment");
  }
  const request = new FetchRequest(rpcUrl);
  request.timeout = 10_000;
  // staticNetwork: fail at once if the node is down. cacheTimeout: avoid reusing an old nonce.
  const provider = new JsonRpcProvider(request, chainId, {
    staticNetwork: Network.from(chainId),
    cacheTimeout: -1,
  });
  const actual = Number(await provider.send("eth_chainId", []));
  if (actual !== chainId) throw new Error(`Wrong chain: expected ${chainId}, node is on ${actual}`);
  if ((await provider.getCode(contractAddress)) === "0x") {
    throw new Error(`No contract at ${contractAddress} on this node (is it synchronized?)`);
  }
  return { provider, registry: new Contract(contractAddress, ABI, provider) };
}

export function readProof(text, { chainId, contractAddress }) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The proof file is not valid JSON");
  }
  const shapeOk =
    typeof data?.batchId === "string" &&
    Array.isArray(data.proof) &&
    data.proof.every((h) => typeof h === "string" && BYTES32.test(h));
  if (!shapeOk) throw new Error("The proof file is missing a batch ID or a well-formed Merkle proof");
  if (data.chainId !== null && data.chainId !== undefined && data.chainId !== chainId) {
    throw new Error(`This proof is for chain ${data.chainId}, not ${chainId}`);
  }
  if (data.contractAddress && String(data.contractAddress).toLowerCase() !== contractAddress.toLowerCase()) {
    throw new Error("This proof is for a different contract");
  }
  return data;
}

// Read-only call. The root comes from the contract, not from the proof file.
export async function checkDiploma(registry, hash, proof = null) {
  const code = proof
    ? await registry.verifyBatch(batchKey(proof.batchId), hash, proof.proof)
    : await registry.verify(hash);
  const status = STATUS[Number(code)];
  if (!status) throw new Error(`Unexpected status from the contract: ${code}`);
  return status;
}
