# Diploma application

Hashes diploma PDFs, builds the Merkle tree and proofs, and provides two web pages: verification
(anyone) and issuing/revoking (University). PDFs and names never go on the blockchain.

Tested with Node.js 22.24 and Geth 1.11.6. Library versions are fixed in `package-lock.json`.

## Commands (run in `app/`)

| Command | What it does |
| --- | --- |
| `npm ci` | Install the dependencies |
| `npm test` | Run all tests. The contract tests compile `contracts/src/CertificateRegistry.sol` and run it on a temporary `geth --dev` |
| `npm run batch` | Hash the sample PDFs and write the tree and the proofs |
| `npm run verify -- diploma.pdf proof.json` | Offline check of one proof |
| `npm start` | Serve the pages at http://127.0.0.1:8000 |
| `npm run generate -- --force` | Replace the sample PDFs (changes every hash and the root) |

`npm run batch` also accepts `--batch-id`, `--input`, `--contract` and `--chain-id`.

## How it works

1. **Fingerprint.** SHA-256 turns the PDF bytes into 32 bytes. Changing one byte of the file gives a
   completely different result.
2. **Leaf.** `keccak256(bytes.concat(keccak256(abi.encode(hash))))`. Hashing twice prevents an
   internal tree node from being passed off as a leaf.
3. **Tree.** Leaves are sorted, then hashed in pairs up to a single value, the root. Each pair is
   sorted before hashing, so a proof does not need left/right positions.
4. **Proof.** The sibling hashes needed to climb from one leaf to the root: 3 or 4 for 10 diplomas.
5. **Verification.** The page hashes the PDF itself and calls the contract with `eth_call`. The
   contract recomputes the root and compares it with the one it stored. The root written in the
   JSON file is never trusted, because a forger could write their own.

SHA-256 identifies the document. Keccak-256 is used inside the tree because Solidity computes it
cheaply and OpenZeppelin's `MerkleProof` uses it.

## Connecting to a network

1. Put the `chainId`, contract address and RPC URLs in `web/config.json`. The ports there are
   placeholders.
2. The ABI is in `lib/registry.js`. It expects:
   - `batchId` is a `bytes32`, computed as `keccak256` of the readable label;
   - `hash` is a `bytes32`;
   - `verify` and `verifyBatch` return `0` unknown, `1` valid, `2` revoked.
3. Start the University and Verifier nodes with `--http --http.api eth,net,web3
   --http.corsdomain http://127.0.0.1:8000,http://localhost:8000` (the two names of the page's
   origin), otherwise the browser blocks the requests.
4. The University account needs the ISSUER role and some ether on the private network.

The issuing page decrypts the keystore file in the browser and signs there, so the node never needs
an unlocked account. Use test accounts only.

The contract tests need Geth. They are skipped if `geth` is not on the PATH, unless `GETH` points
to a binary, for example the one installed by `node network.js setup`:

```powershell
$env:GETH = "$env:LOCALAPPDATA\blockchain-tp\dl\geth-windows-amd64-1.11.6-ea9e62ca\geth.exe"
npm test
```

`data/single/diploma-11.pdf` is an eleventh fictitious diploma, made with the same template but kept
out of `data/diplomas/` so the class and its root do not change. It is the sample for issuing a
diploma alone (validation scenario 1).
