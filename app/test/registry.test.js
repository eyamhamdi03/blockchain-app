// Runs the real CertificateRegistry on a temporary geth --dev chain.
// Set GETH to use a binary that is not on the PATH, e.g. the one installed by `node network.js setup`.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ContractFactory, JsonRpcProvider, Wallet, id, parseEther } from "ethers";
import { sha256Hex } from "../lib/hash.js";
import { buildTree, createProof } from "../lib/merkle.js";
import { batchKey, checkDiploma, connect, readProof } from "../lib/registry.js";

const PORT = 18545;
const GETH = process.env.GETH ?? "geth";
const skip = spawnSync(GETH, ["version"]).status === 0 ? false : "geth is not installed (or set GETH)";
const require = createRequire(import.meta.url);
const DIPLOMAS = join(import.meta.dirname, "../data/diplomas");
const CONTRACT = join(import.meta.dirname, "../../contracts/src/CertificateRegistry.sol");
let geth, dir, setup, deployer, provider, issuer, registry, hashes, tree, network;

async function compileRegistry() {
  const solc = require("solc");
  const input = {
    language: "Solidity",
    sources: { "CertificateRegistry.sol": { content: await readFile(CONTRACT, "utf8") } },
    settings: { evmVersion: "paris", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const { readFileSync } = require("node:fs");
  const findImports = (path) => ({ contents: readFileSync(require.resolve(path), "utf8") });
  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
  const errors = (output.errors ?? []).filter((e) => e.severity === "error");
  assert.deepEqual(errors, []);
  return output.contracts["CertificateRegistry.sol"].CertificateRegistry;
}

const send = async (transaction) => (await transaction).wait();

before(async () => {
  if (skip) return;
  dir = await mkdtemp(join(tmpdir(), "diploma-test-"));
  geth = spawn(GETH, ["--dev", "--datadir", dir, "--http", "--http.port", String(PORT),
    "--port", "0", "--nodiscover", "--ipcdisable", "--verbosity", "1"], { stdio: "ignore" });
  const compiled = await compileRegistry();
  setup = new JsonRpcProvider(`http://127.0.0.1:${PORT}`, 1337, { staticNetwork: true, pollingInterval: 100, cacheTimeout: -1 });
  for (let i = 0; ; i++) {
    try { await setup.send("eth_chainId", []); break; } catch (error) {
      if (i === 100 || geth.exitCode !== null) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  deployer = await setup.getSigner();
  issuer = Wallet.createRandom().connect(setup);
  await send(deployer.sendTransaction({ to: issuer.address, value: parseEther("10") }));
  const contract = await new ContractFactory(compiled.abi, compiled.evm.bytecode.object, deployer).deploy(issuer.address);
  await contract.waitForDeployment();

  network = { rpcUrl: `http://127.0.0.1:${PORT}`, chainId: 1337, contractAddress: await contract.getAddress() };
  ({ provider, registry } = await connect(network));
  const files = (await readdir(DIPLOMAS)).filter((f) => f.endsWith(".pdf")).sort();
  hashes = await Promise.all(files.map(async (f) => sha256Hex(await readFile(join(DIPLOMAS, f)))));
  tree = buildTree(hashes);
  await send(registry.connect(issuer).issueBatch(batchKey("CLASS"), tree.root));
});

after(async () => {
  provider?.destroy();
  setup?.destroy();
  if (geth && geth.exitCode === null) {
    const closed = new Promise((resolve) => geth.once("exit", resolve));
    geth.kill();
    await closed;
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});

const proofFor = (hash) => createProof(tree, { batchId: "CLASS", hash, ...network });

test("Solidity accepts the proof of every sample diploma", { skip }, async () => {
  for (const hash of hashes) assert.equal(await checkDiploma(registry, hash, proofFor(hash)), "valid");
});

test("wrong hash, wrong proof and wrong batch are unknown", { skip }, async () => {
  const proof = proofFor(hashes[0]);
  const other = await sha256Hex(new TextEncoder().encode("modified PDF"));
  assert.equal(await checkDiploma(registry, other, proof), "unknown");
  assert.equal(await checkDiploma(registry, hashes[0], { ...proof, proof: [other, ...proof.proof.slice(1)] }), "unknown");
  assert.equal(await checkDiploma(registry, hashes[0], { ...proof, batchId: "OTHER" }), "unknown");
});

test("a self-made root in the proof file is not trusted", { skip }, async () => {
  const forged = await sha256Hex(new TextEncoder().encode("forged diploma"));
  const forgedTree = buildTree([forged]);
  const proof = createProof(forgedTree, { batchId: "CLASS", hash: forged, ...network });
  assert.equal(await checkDiploma(registry, forged, proof), "unknown");
});

test("single diploma: unknown, valid, then revoked", { skip }, async () => {
  const hash = await sha256Hex(new TextEncoder().encode("single diploma"));
  assert.equal(await checkDiploma(registry, hash), "unknown");
  await send(registry.connect(issuer).issue(hash));
  assert.equal(await checkDiploma(registry, hash), "valid");
  await send(registry.connect(issuer).revoke(hash, "Administrative error"));
  assert.equal(await checkDiploma(registry, hash), "revoked");
});

test("revoking one batch diploma leaves the others valid", { skip }, async () => {
  await send(registry.connect(issuer).revoke(hashes[9], "Administrative error"));
  assert.equal(await checkDiploma(registry, hashes[9], proofFor(hashes[9])), "revoked");
  assert.equal(await checkDiploma(registry, hashes[8], proofFor(hashes[8])), "valid");
});

test("only the ISSUER account can write, not even the deployer", { skip }, async () => {
  const hash = await sha256Hex(new TextEncoder().encode("unauthorized diploma"));
  const unauthorized = (error) => error.data?.startsWith(id("AccessControlUnauthorizedAccount(address,bytes32)").slice(0, 10));
  await assert.rejects(registry.connect(deployer).issue.staticCall(hash), unauthorized);
  await assert.rejects(registry.connect(deployer).revoke.staticCall(hashes[0], "Administrative error"), unauthorized);
  assert.equal(await checkDiploma(registry, hash), "unknown");
});

test("wrong chain, missing contract and dead node give clear errors", { skip }, async () => {
  await assert.rejects(connect({ ...network, chainId: 5 }), /Wrong chain/);
  await assert.rejects(connect({ ...network, contractAddress: issuer.address }), /No contract/);
  await assert.rejects(connect({ ...network, contractAddress: null }), /no contract yet/);
  await assert.rejects(connect({ ...network, rpcUrl: "http://127.0.0.1:1" }));
});

test("proof files are validated", () => {
  const net = { chainId: 1337, contractAddress: "0x" + "ab".repeat(20) };
  const good = { batchId: "CLASS", proof: ["0x" + "11".repeat(32)], ...net };
  assert.equal(readProof(JSON.stringify(good), net).batchId, "CLASS");
  assert.throws(() => readProof("{", net), /not valid JSON/);
  assert.throws(() => readProof("null", net), /missing/);
  assert.throws(() => readProof(JSON.stringify({ ...good, proof: ["0x12"] }), net), /missing/);
  assert.throws(() => readProof(JSON.stringify({ ...good, chainId: 5 }), net), /chain 5/);
  assert.throws(() => readProof(JSON.stringify({ ...good, contractAddress: "0x" + "cd".repeat(20) }), net), /different contract/);
});
