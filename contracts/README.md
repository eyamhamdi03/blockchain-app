# CertificateRegistry contract

Stores diploma fingerprints (SHA-256) and class Merkle roots, with OpenZeppelin `AccessControl`
and `MerkleProof`. No PDF, name or registration number goes on the chain.

Tested with Node.js 22.24, Hardhat 3.25 and solc 0.8.28. Library versions are fixed in
`package-lock.json`.

## Commands (run in `contracts/`)

| Command | What it does |
| --- | --- |
| `npm ci` | Install the dependencies |
| `npm run compile` | Compile the contract into `artifacts/` |
| `npm test` | Run the unit tests on Hardhat's simulated network (no Geth needed) |
| `npm run gas` | Measure the gas cost of issuing diplomas (see below) |
| `npx hardhat run scripts/deploy.js --network poa` (or `pow`) | Deploy on a private network and write its address in the app config |
| `npx hardhat run scripts/check-e2e.js --network poa` (or `pow`) | Run validation scenarios 1 to 6 and save the results in `results/validation/` |

On Windows, if PowerShell refuses `npm` or `npx`, use `npm.cmd` and `npx.cmd`.

## Deployment on the private networks

The networks must be running first (see [network/README.md](../network/README.md)):

```
cd network
node network.js setup        # once
node network.js start poa    # or pow, or both without a name
cd ../contracts
npm ci
npx hardhat run scripts/deploy.js --network poa
npx hardhat run scripts/check-e2e.js --network poa
```

`hardhat.config.js` defines two networks, both on the University node:

| Network | RPC | chainId | Confirmations waited |
| --- | --- | --- | --- |
| `poa` | `http://127.0.0.1:8142` | 43 | 2 |
| `pow` | `http://127.0.0.1:8042` | 42 | 6 |

With three Clique signers, two blocks rule out a reorganization (report, section 4.3). PoW gives no
such guarantee, so the script waits longer.

Accounts come from Hardhat's public test mnemonic: account 0 deploys and becomes ADMIN, account 1
(the University, `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`) receives `ISSUER_ROLE`.
The URLs, chainIds and mnemonic repeat `network/config.js`, the reference for the networks: change
both together.

`deploy.js`:

1. refuses any network other than `pow` and `poa`, and checks the chainId and the deployer's balance;
2. deploys `CertificateRegistry(university)` and waits for the confirmations;
3. checks the roles: the deployer is ADMIN and not ISSUER, the University is ISSUER;
4. writes `deployments/<network>.json` (address, transaction, block, chainId, date);
5. puts the address in the matching entry of `app/web/config.json`.

The deployer sends no other transaction, so on a new chain the contract always gets the same
address (it depends only on the deployer and its nonce, 0). The committed `config.json` is then
still right after a redeployment, provided the deployment is the deployer's first transaction.

**`node network.js reset` deletes the chain, and the contract with it.** Deploy again afterwards,
then issue the classes again: the diplomas recorded before are gone.

`check-e2e.js` sends its transactions, and checks which steps are already done, through the
University node. It checks every result from the Verifier node (8044 or 8144) with the app's own
code in `app/lib`. It covers validation scenarios 1 to 6 of the project guide:

| Scenario | What the script does | Expected from the Verifier |
| --- | --- | --- |
| 1. Issued by the University, verified by the Verifier | issues `app/data/single/diploma-11.pdf` alone | valid, without a proof |
| 2. Modified PDF | adds one byte to `diploma-01` and to `diploma-11` | unknown |
| 3. Revoked diploma | revokes `diploma-10` of the class | revoked; the 9 others stay valid |
| 4. Unauthorized account | calls `issue` from account 2, which has no role | `AccessControlUnauthorizedAccount` |
| 5. Batch diploma with its proof | issues the class `INSAT-GL-2026` (`app/data/batches/`) | `diploma-01` valid |
| 6. Modified Merkle proof | changes one hash of the proof of `diploma-02`, then uses the proof of `diploma-03` | unknown |

Scenarios 7 and 8 (a restarted node, a partition) are the network tests in `network/resilience.js`.

Steps already done on the chain are skipped, so the script can run again. It writes
`results/validation/e2e-<network>.json`: each scenario with its result, the transaction and block
that did it (found in the contract's events when an earlier run did it) and the Verifier's block.

## Roles

| Role | Given to | Can do |
| --- | --- | --- |
| `DEFAULT_ADMIN_ROLE` | the deployer (`msg.sender`) | grant and revoke roles |
| `ISSUER_ROLE` | the address passed to the constructor (the University) | `issue`, `issueBatch`, `revoke` |

The deployer is not an issuer unless an admin grants itself the role.

## Functions

| Function | Who | Notes |
| --- | --- | --- |
| `issue(hash)` | ISSUER | Rejects a zero hash and a hash already issued |
| `issueBatch(batchId, root)` | ISSUER | `batchId` is `keccak256` of the class label. A batch cannot be overwritten |
| `revoke(hash, reason)` | ISSUER | Works for single and batch diplomas. The reason is only emitted, never stored |
| `verify(hash)` | anyone | `0` unknown, `1` valid, `2` revoked |
| `verifyBatch(batchId, hash, proof)` | anyone | Same values. The root is read from the contract, never from the proof |

Events: `DiplomaIssued`, `BatchIssued`, `DiplomaRevoked`.

Known limits, because batch members are not stored one by one:

- Revocation is final. `revoke` accepts any hash, even one not issued yet, and there is no way to
  undo it. Check the file before revoking.
- `issue` rejects a hash already issued alone, but cannot detect a hash that is already in a batch.

The Merkle leaf is `keccak256(bytes.concat(keccak256(abi.encode(hash))))`, the one used by
`StandardMerkleTree` with leaf type `bytes32` in `app/lib/merkle.js`. A test checks the proof
files in `app/data/batches/` against the contract.

## Compatibility with the private networks

Our Geth 1.11.6 networks stop at London, so the contract is compiled with `evmVersion: "paris"`
and the tests run on a simulated London chain. Bytecode compiled for Shanghai or later would
use `PUSH0` and fail to deploy.

The test accounts are Hardhat's first three default accounts, the same ones as in
[network/README.md](../network/README.md): deployer, university, unauthorized.

## Gas measurements

[scripts/measure-gas.js](scripts/measure-gas.js) issues 1, 10, 50 and 100 diplomas on Hardhat's
simulated London chain, once with one `issue` per diploma and once as one `issueBatch` with the
class Merkle root (`StandardMerkleTree`, leaf type `bytes32`, as in `app/lib/merkle.js`). It also
measures the deployment and `revoke`. Every scenario uses a newly deployed contract.

- Issuing, deployment and `revoke`: the `gasUsed` of the transaction receipt.
- `verify` and `verifyBatch`: views, so they are measured with `estimateGas`, which includes the
  21,000 base cost of a transaction. A verifier's `eth_call` is free.

To reproduce, in `contracts/`:

```sh
npm ci
npm run gas        # writes ../results/contract/gas.json and gas-table.md
python plot.py     # writes ../results/contract/gas.png, needs matplotlib
```

`gas.json` records the conditions: Hardhat and solc versions, optimizer runs, evmVersion,
hardfork and date. The values were not measured on the Geth networks. Gas depends on the EVM
rules, London on both, and not on the consensus, so they should be the same there.
