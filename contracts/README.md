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
