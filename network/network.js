// node network.js <setup|start|stop|status|reset> [pow|poa|all]
import { rmSync } from "node:fs";
import { join } from "node:path";
import { HOME, pickNetworks } from "./config.js";
import { init, isUp, peerCount, setup, startNetwork, stopNode } from "./nodes.js";
import { head } from "./rpc.js";

async function status(network) {
  const rows = await Promise.all(network.nodes.map(async (node) => {
    const base = { node: node.number, actor: node.actor, http: node.httpPort };
    if (!(await isUp(node))) return { ...base, state: "stopped" };
    const { number, hash } = await head(node);
    return { ...base, state: "running", peers: await peerCount(node), block: number, hash: `${hash.slice(0, 18)}…` };
  }));
  console.log(network.label);
  console.table(rows);
}

const commands = {
  start: async (network) => { await startNetwork(network); await status(network); },
  stop: async (network) => { await Promise.all(network.nodes.map(stopNode)); await status(network); },
  status,
  // Deletes the chain (and any contract deployed on it), then starts again from the genesis.
  reset: async (network) => {
    await Promise.all(network.nodes.map(stopNode));
    rmSync(join(HOME, network.name), { recursive: true, force: true });
    await init(network);
  },
};

const [command, target = "all"] = process.argv.slice(2);
try {
  if (command === "setup") await setup();
  else if (commands[command]) for (const network of pickNetworks(target)) await commands[command](network);
  else throw new Error("Usage: node network.js <setup|start|stop|status|reset> [pow|poa|all]");
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
