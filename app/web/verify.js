import { checkDiploma, connect, readProof } from "../lib/registry.js";
import { $, hashFile, loadNetworks, messageOf, setUpDropZones } from "./common.js";

const MESSAGES = {
  valid: ["Valid", "This diploma was issued by the University and has not been revoked."],
  revoked: ["Revoked", "The University issued this diploma, then revoked it."],
  unknown: ["Unknown or invalid", "The blockchain does not recognise this file."],
};

function show(status, title, detail, hash) {
  $("result").className = `result ${status}`;
  $("title").textContent = title;
  $("detail").textContent = detail;
  $("hash").textContent = hash ?? "";
  $("hash-line").hidden = !hash;
  $("result").hidden = false;
  $("result").scrollIntoView({ block: "nearest" });
}

async function verify(selectedNetwork) {
  let hash;
  $("submit").disabled = true;
  $("submit").textContent = "Checking…";
  $("result").hidden = true;
  try {
    const network = selectedNetwork();
    const proofFile = $("proof").files[0];
    hash = await hashFile($("pdf").files[0]);
    const proof = proofFile ? readProof(await proofFile.text(), network) : null;
    const { registry } = await connect(network);
    const status = await checkDiploma(registry, hash, proof);
    let [title, detail] = MESSAGES[status];
    if (status === "unknown" && !proof) detail += " If it was issued as part of a class, add its proof file.";
    show(status, title, detail, hash);
  } catch (error) {
    // Not the same as an invalid diploma
    show("error", "Could not check", messageOf(error), hash);
  } finally {
    $("submit").disabled = false;
    $("submit").textContent = "Verify diploma";
  }
}

setUpDropZones();
try {
  const selectedNetwork = await loadNetworks("verifierRpc");
  $("form").addEventListener("submit", (event) => {
    event.preventDefault();
    verify(selectedNetwork);
  });
  $("form").addEventListener("change", () => { $("result").hidden = true; });
} catch (error) {
  show("error", "Could not start", messageOf(error));
}
