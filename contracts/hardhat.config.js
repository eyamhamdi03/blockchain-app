import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatNodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import { defineConfig } from "hardhat/config";

// TEST KEYS ONLY: Hardhat's public mnemonic, funded in both genesis files.
// Accounts 0, 1, 2 are the deployer (ADMIN), the university (ISSUER) and an unauthorized account.
const TEST_ACCOUNTS = { mnemonic: "test test test test test test test test test test test junk", count: 3 };

export default defineConfig({
  plugins: [hardhatEthers, hardhatNodeTestRunner],
  paths: { sources: "src" },
  solidity: {
    version: "0.8.28",
    settings: {
      // Our Geth 1.11.6 networks stop at London: no PUSH0, so no Shanghai bytecode
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    default: { type: "edr-simulated", hardfork: "london" },
    // University nodes of the two private Geth networks (see network/README.md)
    pow: { type: "http", url: "http://127.0.0.1:8042", chainId: 42, accounts: TEST_ACCOUNTS },
    poa: { type: "http", url: "http://127.0.0.1:8142", chainId: 43, accounts: TEST_ACCOUNTS },
  },
});
