import { sha256Hex } from "../lib/hash.js";

export const $ = (id) => document.getElementById(id);
export const hashFile = async (file) => sha256Hex(await file.arrayBuffer());
export const messageOf = (error) => error.shortMessage ?? error.message;

export async function loadNetworks(rpcField) {
  const response = await fetch("config.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Cannot load config.json");
  const { networks } = await response.json();
  networks.forEach((n, i) => $("network").add(new Option(n.name, i)));
  return () => {
    const network = networks[$("network").value];
    return { ...network, rpcUrl: network[rpcField] };
  };
}
