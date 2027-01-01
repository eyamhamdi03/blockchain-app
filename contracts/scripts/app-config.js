import { readFile, writeFile } from "node:fs/promises";

const APP_CONFIG = new URL("../../app/web/config.json", import.meta.url);

// Finds the entry of app/web/config.json for the chain the provider is on.
export async function readAppNetwork(provider) {
  const chainId = Number((await provider.getNetwork()).chainId);
  const text = await readFile(APP_CONFIG, "utf8");
  const config = JSON.parse(text);
  const appNetwork = config.networks.find((n) => n.chainId === chainId);
  if (!appNetwork) throw new Error(`No network with chainId ${chainId} in app/web/config.json`);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const save = () => writeFile(APP_CONFIG, (JSON.stringify(config, null, 2) + "\n").replace(/\n/g, eol));
  return { chainId, appNetwork, save };
}
