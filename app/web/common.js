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

// Show the chosen file names inside each drop zone
export function setUpDropZones() {
  for (const zone of document.querySelectorAll(".drop")) {
    const input = zone.querySelector("input");
    const label = zone.querySelector(".file-name");
    const prompt = label.textContent;
    const update = () => {
      const { files } = input;
      label.textContent = files.length > 1 ? `${files.length} files selected` : files[0]?.name ?? prompt;
      zone.classList.toggle("filled", files.length > 0);
    };
    input.addEventListener("change", update);
    input.addEventListener("dragenter", () => zone.classList.add("over"));
    for (const type of ["dragleave", "drop"]) input.addEventListener(type, () => zone.classList.remove("over"));
    update(); // the browser may restore files after a reload
  }
}
