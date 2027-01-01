import { mkdir, writeFile } from "node:fs/promises";
import { network } from "hardhat";
import { readAppNetwork } from "./app-config.js";

// Two blocks rule out a reorg with three Clique signers (report, 4.3). PoW has no such bound.
const CONFIRMATIONS = { poa: 2, pow: 6 };

const { ethers, networkName, networkConfig } = await network.create();
if (!(networkName in CONFIRMATIONS)) {
  throw new Error(`Use --network pow or --network poa (got "${networkName}")`);
}

const { chainId, appNetwork, save } = await readAppNetwork(ethers.provider);
if (chainId !== networkConfig.chainId) throw new Error(`Node is on chain ${chainId}, expected ${networkConfig.chainId}`);
const [deployer, university] = await ethers.getSigners();
const balance = await ethers.provider.getBalance(deployer.address);
if (balance === 0n) throw new Error(`Deployer ${deployer.address} has no ether on this network`);

console.log(`Deploying CertificateRegistry on ${networkName} (chain ${chainId}) from ${deployer.address}`);
const registry = await ethers.deployContract("CertificateRegistry", [university.address]);
const tx = registry.deploymentTransaction();
console.log(`Transaction ${tx.hash}, waiting for ${CONFIRMATIONS[networkName]} confirmations…`);
const receipt = await tx.wait(CONFIRMATIONS[networkName]);
const address = await registry.getAddress();

const roles = {
  deployerIsAdmin: await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), deployer.address),
  universityIsIssuer: await registry.hasRole(await registry.ISSUER_ROLE(), university.address),
  deployerIsIssuer: await registry.hasRole(await registry.ISSUER_ROLE(), deployer.address),
};
if (!roles.deployerIsAdmin || !roles.universityIsIssuer || roles.deployerIsIssuer) {
  throw new Error(`Unexpected roles: ${JSON.stringify(roles)}`);
}

const block = await ethers.provider.getBlock(receipt.blockNumber);
const deployment = {
  network: networkName,
  chainId,
  address,
  transactionHash: tx.hash,
  blockNumber: receipt.blockNumber,
  blockHash: receipt.blockHash,
  deployedAt: new Date(block.timestamp * 1000).toISOString(),
  deployer: deployer.address,
  university: university.address,
  gasUsed: receipt.gasUsed.toString(),
};
await mkdir(new URL("../deployments/", import.meta.url), { recursive: true });
await writeFile(new URL(`../deployments/${networkName}.json`, import.meta.url), JSON.stringify(deployment, null, 2) + "\n");

appNetwork.contractAddress = address;
await save();

console.log(`Deployed at ${address}, block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
console.log("Roles checked: deployer is ADMIN, university is ISSUER, deployer is not ISSUER");
console.log(`Written: contracts/deployments/${networkName}.json and app/web/config.json`);
