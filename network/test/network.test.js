import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NETWORKS } from "../config.js";
import { genesis } from "../make-genesis.js";
import { enode } from "../nodes.js";
import { mean, std } from "../stats.js";

test("the committed genesis files match their generator", () => {
  for (const name of Object.keys(NETWORKS)) {
    const file = JSON.parse(readFileSync(new URL(`../genesis/${name}.json`, import.meta.url), "utf8"));
    assert.deepEqual(file, genesis(name));
  }
});

test("Clique extraData holds the three signers, sorted", () => {
  const { extraData } = genesis("poa");
  assert.equal(extraData.length, 2 + 2 * (32 + 3 * 20 + 65));
  const signers = extraData.slice(66, 66 + 120).match(/.{40}/g);
  assert.deepEqual(signers, [...signers].sort());
  assert.deepEqual(new Set(signers), new Set(NETWORKS.poa.nodes.map((n) => n.sealer.address.slice(2).toLowerCase())));
});

test("ports, chain IDs and node identities never collide", () => {
  const nodes = Object.values(NETWORKS).flatMap((n) => n.nodes);
  const ports = nodes.flatMap((n) => [n.httpPort, n.p2pPort, n.authPort]);
  assert.equal(new Set(ports).size, ports.length);
  assert.equal(new Set(nodes.map(enode)).size, nodes.length);
  assert.notEqual(NETWORKS.pow.chainId, NETWORKS.poa.chainId);
});

test("mean and sample standard deviation", () => {
  assert.equal(mean([2, 4, 6]), 4);
  assert.equal(std([2, 4, 6]), 2);
});
