// npx hardhat run scripts/deploy.js --network <pow|poa>
// Deploys CertificateRegistry, checks the roles, records the deployment and updates the app config.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { network } from "hardhat";

const UNIVERSITY = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat test account 1
// Clique with three signers: two blocks are enough to rule out a reorg (report, section 4.3).
// PoW gives no absolute guarantee, the risk only drops with each block.
const CONFIRMATIONS = { poa: 2, pow: 6 };
const APP_CONFIG = new URL("../../app/web/config.json", import.meta.url);

const { ethers, networkName, networkConfig } = await network.create();
if (!(networkName in CONFIRMATIONS)) {
  throw new Error(`Use --network pow or --network poa (got "${networkName}")`);
}

const chainId = Number((await ethers.provider.getNetwork()).chainId);
if (chainId !== networkConfig.chainId) throw new Error(`Node is on chain ${chainId}, expected ${networkConfig.chainId}`);
const [deployer] = await ethers.getSigners();
const balance = await ethers.provider.getBalance(deployer.address);
if (balance === 0n) throw new Error(`Deployer ${deployer.address} has no ether on this network`);

console.log(`Deploying CertificateRegistry on ${networkName} (chain ${chainId}) from ${deployer.address}`);
const registry = await ethers.deployContract("CertificateRegistry", [UNIVERSITY]);
const tx = registry.deploymentTransaction();
console.log(`Transaction ${tx.hash}, waiting for ${CONFIRMATIONS[networkName]} confirmations…`);
const receipt = await tx.wait(CONFIRMATIONS[networkName]);
const address = await registry.getAddress();

const roles = {
  deployerIsAdmin: await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), deployer.address),
  universityIsIssuer: await registry.hasRole(await registry.ISSUER_ROLE(), UNIVERSITY),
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
  university: UNIVERSITY,
  gasUsed: receipt.gasUsed.toString(),
};
await mkdir(new URL("../deployments/", import.meta.url), { recursive: true });
await writeFile(new URL(`../deployments/${networkName}.json`, import.meta.url), JSON.stringify(deployment, null, 2) + "\n");

const text = await readFile(APP_CONFIG, "utf8");
const config = JSON.parse(text);
const entry = config.networks.find((n) => n.chainId === chainId);
if (!entry) throw new Error(`No network with chainId ${chainId} in app/web/config.json`);
entry.contractAddress = address;
const eol = text.includes("\r\n") ? "\r\n" : "\n";
await writeFile(APP_CONFIG, (JSON.stringify(config, null, 2) + "\n").replace(/\n/g, eol));

console.log(`Deployed at ${address}, block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
console.log("Roles checked: deployer is ADMIN, university is ISSUER, deployer is not ISSUER");
console.log(`Written: contracts/deployments/${networkName}.json and app/web/config.json`);
