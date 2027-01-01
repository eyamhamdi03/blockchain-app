import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { network } from "hardhat";

const { ethers } = await network.create();
// Same accounts as the private networks: deployer (ADMIN), university (ISSUER), unauthorized
const [deployer, university, unauthorized] = await ethers.getSigners();

const Status = { Unknown: 0n, Valid: 1n, Revoked: 2n };
const diplomaHash = (i) => ethers.sha256(ethers.toUtf8Bytes(`diploma-${i}`));
const batchKey = (label) => ethers.id(label);

async function deploy() {
  const registry = await ethers.deployContract("CertificateRegistry", [university.address]);
  return { registry, asIssuer: registry.connect(university) };
}

async function issueClass(asIssuer, label, size) {
  const hashes = Array.from({ length: size }, (_, i) => diplomaHash(`${label}-${i}`));
  const tree = StandardMerkleTree.of(hashes.map((h) => [h]), ["bytes32"]);
  await (await asIssuer.issueBatch(batchKey(label), tree.root)).wait();
  return { hashes, tree };
}

const registryInterface = (await ethers.getContractFactory("CertificateRegistry")).interface;

async function assertRevert(transaction, errorName) {
  await assert.rejects(transaction, (error) => {
    assert.ok(error.data, error.message);
    assert.equal(registryInterface.parseError(error.data)?.name, errorName, error.message);
    return true;
  });
}

async function eventArgs(registry, transaction, eventName) {
  const receipt = await (await transaction).wait();
  const event = receipt.logs.map((log) => registry.interface.parseLog(log)).find((e) => e?.name === eventName);
  assert.ok(event, `${eventName} was not emitted`);
  return event.args;
}

describe("CertificateRegistry", () => {
  describe("roles", () => {
    it("gives ADMIN to the deployer and ISSUER to the University only", async () => {
      const { registry } = await deploy();
      const issuerRole = await registry.ISSUER_ROLE();
      assert.equal(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), deployer.address), true);
      assert.equal(await registry.hasRole(issuerRole, university.address), true);
      assert.equal(await registry.hasRole(issuerRole, deployer.address), false);
    });

    it("refuses a zero issuer address", async () => {
      const factory = await ethers.getContractFactory("CertificateRegistry");
      await assertRevert(factory.deploy(ethers.ZeroAddress), "ZeroValue");
    });
  });

  describe("single diplomas", () => {
    it("1. issues a diploma and emits DiplomaIssued", async () => {
      const { registry, asIssuer } = await deploy();
      const args = await eventArgs(registry, asIssuer.issue(diplomaHash(1)), "DiplomaIssued");
      assert.equal(args.hash, diplomaHash(1));
      assert.equal(args.issuer, university.address);
    });

    it("2. rejects a fingerprint that is already registered", async () => {
      const { asIssuer } = await deploy();
      await (await asIssuer.issue(diplomaHash(1))).wait();
      await assertRevert(asIssuer.issue(diplomaHash(1)), "AlreadyIssued");
    });

    it("3. rejects every write from an account without the ISSUER role", async () => {
      const { registry } = await deploy();
      const asStranger = registry.connect(unauthorized);
      await assertRevert(asStranger.issue(diplomaHash(1)), "AccessControlUnauthorizedAccount");
      await assertRevert(asStranger.issueBatch(batchKey("CLASS"), diplomaHash(2)), "AccessControlUnauthorizedAccount");
      await assertRevert(asStranger.revoke(diplomaHash(1), "error in grades"), "AccessControlUnauthorizedAccount");
      await assertRevert(registry.issue(diplomaHash(1)), "AccessControlUnauthorizedAccount");
    });

    it("4. verifies an issued diploma as valid and any other hash as unknown", async () => {
      const { registry, asIssuer } = await deploy();
      await (await asIssuer.issue(diplomaHash(1))).wait();
      assert.equal(await registry.verify(diplomaHash(1)), Status.Valid);
      assert.equal(await registry.verify(diplomaHash(2)), Status.Unknown);
    });

    it("5. revokes a diploma with a reason and emits DiplomaRevoked", async () => {
      const { registry, asIssuer } = await deploy();
      await (await asIssuer.issue(diplomaHash(1))).wait();
      const args = await eventArgs(registry, asIssuer.revoke(diplomaHash(1), "error in grades"), "DiplomaRevoked");
      assert.equal(args.hash, diplomaHash(1));
      assert.equal(args.reason, "error in grades");
      assert.equal(args.issuer, university.address);
      await assertRevert(asIssuer.revoke(diplomaHash(1), "again"), "AlreadyRevoked");
      await assertRevert(asIssuer.revoke(diplomaHash(2), ""), "EmptyReason");
    });

    it("6. verifies a revoked diploma as revoked", async () => {
      const { registry, asIssuer } = await deploy();
      await (await asIssuer.issue(diplomaHash(1))).wait();
      await (await asIssuer.revoke(diplomaHash(1), "error in grades")).wait();
      assert.equal(await registry.verify(diplomaHash(1)), Status.Revoked);
    });

    it("rejects a zero hash", async () => {
      const { asIssuer } = await deploy();
      await assertRevert(asIssuer.issue(ethers.ZeroHash), "ZeroValue");
      await assertRevert(asIssuer.revoke(ethers.ZeroHash, "error in grades"), "ZeroValue");
    });
  });

  describe("batches", () => {
    it("7. accepts a valid Merkle proof for every diploma of a batch", async () => {
      const { registry, asIssuer } = await deploy();
      const { hashes, tree } = await issueClass(asIssuer, "CLASS", 10);
      for (const hash of hashes) {
        assert.equal(await registry.verifyBatch(batchKey("CLASS"), hash, tree.getProof([hash])), Status.Valid);
      }
    });

    it("8. rejects a wrong Merkle proof, a wrong hash and a wrong batch", async () => {
      const { registry, asIssuer } = await deploy();
      const { hashes, tree } = await issueClass(asIssuer, "CLASS", 10);
      const other = await issueClass(asIssuer, "OTHER", 4);
      const proof = tree.getProof([hashes[0]]);
      const modified = [diplomaHash("forged"), ...proof.slice(1)];

      assert.equal(await registry.verifyBatch(batchKey("CLASS"), hashes[0], modified), Status.Unknown);
      assert.equal(await registry.verifyBatch(batchKey("CLASS"), hashes[1], proof), Status.Unknown);
      assert.equal(await registry.verifyBatch(batchKey("CLASS"), diplomaHash("forged"), proof), Status.Unknown);
      assert.equal(await registry.verifyBatch(batchKey("MISSING"), hashes[0], proof), Status.Unknown);
      assert.equal(await registry.verifyBatch(batchKey("OTHER"), hashes[0], proof), Status.Unknown);
      const otherProof = other.tree.getProof([other.hashes[0]]);
      assert.equal(await registry.verifyBatch(batchKey("CLASS"), other.hashes[0], otherProof), Status.Unknown);
    });

    it("emits BatchIssued and refuses to overwrite a batch", async () => {
      const { registry, asIssuer } = await deploy();
      const root = diplomaHash("root");
      const args = await eventArgs(registry, asIssuer.issueBatch(batchKey("CLASS"), root), "BatchIssued");
      assert.deepEqual([args.batchId, args.root, args.issuer], [batchKey("CLASS"), root, university.address]);
      assert.equal(await registry.batchRoots(batchKey("CLASS")), root);
      await assertRevert(asIssuer.issueBatch(batchKey("CLASS"), diplomaHash("other root")), "BatchExists");
      await assertRevert(asIssuer.issueBatch(batchKey("NEW"), ethers.ZeroHash), "ZeroValue");
    });

    it("revoking one batch diploma leaves the rest of the batch valid", async () => {
      const { registry, asIssuer } = await deploy();
      const { hashes, tree } = await issueClass(asIssuer, "CLASS", 10);
      await (await asIssuer.revoke(hashes[3], "error in grades")).wait();
      for (const [i, hash] of hashes.entries()) {
        const expected = i === 3 ? Status.Revoked : Status.Valid;
        assert.equal(await registry.verifyBatch(batchKey("CLASS"), hash, tree.getProof([hash])), expected);
      }
    });

    it("accepts the proof files built by the app", async () => {
      const batchDir = join(import.meta.dirname, "../../app/data/batches/INSAT-GL-2026");
      const tree = StandardMerkleTree.load(JSON.parse(await readFile(join(batchDir, "tree.json"), "utf8")));
      const { registry, asIssuer } = await deploy();
      await (await asIssuer.issueBatch(batchKey("INSAT-GL-2026"), tree.root)).wait();

      const files = (await readdir(join(batchDir, "proofs"))).filter((f) => f.endsWith(".json"));
      assert.equal(files.length, 10);
      for (const file of files) {
        const { batchId, diplomaHash: hash, proof } = JSON.parse(await readFile(join(batchDir, "proofs", file), "utf8"));
        assert.equal(await registry.verifyBatch(batchKey(batchId), hash, proof), Status.Valid, file);
      }
    });
  });
});
