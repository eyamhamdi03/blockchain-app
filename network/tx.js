// Small signed transfers, used to observe the network.
import { Transaction, Wallet } from "ethers";
import { ACCOUNTS } from "./config.js";
import { http } from "./rpc.js";

const signer = new Wallet(ACCOUNTS.load.privateKey);
export const nextNonce = async (node) => Number(await http(node, "eth_getTransactionCount", signer.address, "pending"));

export async function sendTransfer(network, node, nonce, to = ACCOUNTS.unauthorized.address) {
  const raw = await signer.signTransaction(Transaction.from({
    type: 2, chainId: network.chainId, nonce, to, value: 1n, gasLimit: 21_000n,
    maxPriorityFeePerGas: 2_000_000_000n, maxFeePerGas: 20_000_000_000n,
  }));
  return http(node, "eth_sendRawTransaction", raw);
}
export const receipt = (node, hash) => http(node, "eth_getTransactionReceipt", hash);
