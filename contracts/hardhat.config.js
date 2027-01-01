import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatNodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import { defineConfig } from "hardhat/config";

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
  },
});
