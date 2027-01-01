# Diploma verification on a private Ethereum blockchain

INSAT GL5, Blockchain module. Only the SHA-256 fingerprint of a diploma, or the Merkle root of a
class, is recorded on the chain.

| Folder | Content |
| --- | --- |
| [network/](network/README.md) | Three Geth **1.11.6** nodes in PoW and PoA (Clique), measurements, resilience tests |
| [contracts/](contracts/README.md) | `CertificateRegistry` smart contract and its unit tests |
| [app/](app/README.md) | Issuing and verification pages, Merkle proofs |
| [results/](results/) | Measurements, figures and synchronization proofs |
| [report/](report/) | Report sections |

Start with the network, then deploy the contract, then run the application:

```
cd network && npm ci && node network.js setup && node network.js start poa
cd ../contracts && npm ci && npx hardhat run scripts/deploy.js --network poa
cd ../app && npm ci && npm start
```

Use `pow` instead of `poa` for the PoW network. After `node network.js reset`, deploy the contract again.
