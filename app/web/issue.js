import { Wallet } from "ethers";
import { buildTree, createProof } from "../lib/merkle.js";
import { batchKey, connect } from "../lib/registry.js";
import { $, hashFile, loadNetworks, messageOf, setUpDropZones } from "./common.js";

let session = null; // { registry, network }

function log(text, kind = "") {
  const entry = document.createElement("p");
  const time = document.createElement("time");
  time.textContent = new Date().toLocaleTimeString();
  entry.className = kind;
  entry.append(time, text);
  $("log").append(entry);
}

function requireSession() {
  if (!session) throw new Error("Unlock the University account first");
  return session;
}

function onSubmit(formId, action) {
  $(formId).addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $(formId).querySelector(".message");
    message.className = "message";
    message.textContent = "Working…";
    const buttons = document.querySelectorAll("button");
    buttons.forEach((b) => { b.disabled = true; });
    try {
      await action();
      message.textContent = formId === "account-form" ? "" : "Done. Details are in the activity list.";
    } catch (error) {
      message.className = "message error";
      message.textContent = messageOf(error);
      log(`Error: ${messageOf(error)}`, "error");
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  });
}

async function send(label, transaction) {
  const tx = await transaction;
  log(`${label}: sent ${tx.hash}, waiting for a block…`);
  const receipt = await tx.wait();
  log(`${label}: confirmed in block ${receipt.blockNumber}, gas used ${receipt.gasUsed}`);
}

function offerProofs(entries) {
  const links = entries.map(({ name, proof }) => {
    const link = document.createElement("a");
    const json = JSON.stringify(proof, null, 2) + "\n";
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = link.textContent = name.replace(/\.pdf$/i, "") + ".json";
    return link;
  });
  const all = document.createElement("button");
  all.type = "button";
  all.textContent = `Download all ${links.length} proofs`;
  all.addEventListener("click", () => links.forEach((link) => link.click()));
  const list = document.createElement("ul");
  for (const link of links) list.appendChild(document.createElement("li")).append(link);
  $("proofs").replaceChildren(all, list);
}

async function unlock(network) {
  session = null;
  $("account").textContent = "";
  const { provider, registry } = await connect(network);
  const wallet = await Wallet.fromEncryptedJson(await $("keystore").files[0].text(), $("password").value);
  $("password").value = "";
  session = { registry: registry.connect(wallet.connect(provider)), network };
  $("account").textContent = `Unlocked: ${wallet.address}`;
}

async function issue() {
  const { registry, network } = requireSession();
  const files = [...$("pdfs").files];
  const hashes = await Promise.all(files.map(hashFile));

  if (document.querySelector("[name=mode]:checked").value === "single") {
    for (const [i, file] of files.entries()) await send(file.name, registry.issue(hashes[i]));
    return;
  }
  const batchId = $("batch-id").value;
  const tree = buildTree(hashes);
  await send(`Batch ${batchId}`, registry.issueBatch(batchKey(batchId), tree.root));
  log(`Merkle root: ${tree.root}`);
  const { contractAddress, chainId } = network;
  offerProofs(files.map((file, i) => ({
    name: file.name,
    proof: createProof(tree, { batchId, hash: hashes[i], contractAddress, chainId }),
  })));
}

async function revoke() {
  const { registry } = requireSession();
  const file = $("revoke-pdf").files[0];
  await send(`Revoke ${file.name}`, registry.revoke(await hashFile(file), $("reason").value));
}

setUpDropZones();
try {
  const selectedNetwork = await loadNetworks("universityRpc");
  onSubmit("account-form", () => unlock(selectedNetwork()));
  onSubmit("issue-form", issue);
  onSubmit("revoke-form", revoke);
  $("network").addEventListener("change", () => { session = null; $("account").textContent = ""; });
  for (const radio of document.querySelectorAll("[name=mode]")) {
    radio.addEventListener("change", () => {
      const single = radio.value === "single";
      $("batch-row").hidden = single;
      $("batch-id").disabled = single;
    });
  }
} catch (error) {
  log(`Error: ${messageOf(error)}`, "error");
}
