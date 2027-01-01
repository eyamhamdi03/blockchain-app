# Private network: PoW and PoA (Clique)

Three Geth nodes on one machine, in two configurations that can run at the same time.

| Node | PoW: RPC / P2P | PoA: RPC / P2P | PoW role | PoA role |
| --- | --- | --- | --- | --- |
| 1. University | 8042 / 30303 | 8142 / 30313 | miner, issues diplomas | signer, issues diplomas |
| 2. Ministry | 8043 / 30304 | 8143 / 30314 | miner, independent witness | signer, independent witness |
| 3. Verifier | 8044 / 30305 | 8144 / 30315 | miner, read-only calls | signer, read-only calls |

`chainId` and `networkid` are **42** for PoW and **43** for PoA. They differ so that a signed
transaction or a proof file made for one network is never valid on the other.

## Requirements

- Node.js 22 (tested with 22.18)
- **Geth 1.11.6** (`1.11.6-ea9e62ca`), downloaded by `setup` and checked against a pinned SHA-256.
  It is the last line with both engines: Ethash is gone from 1.12, Clique from 1.14.
- About 3 GB of free disk space, of which 2.1 GB for the Ethash files, and 2 GB of free RAM

Tested on Windows 11. The scripts also handle Linux, but this has not been tested. On another
system, set `GETH` to a Geth 1.11.x binary.

## Commands (run in `network/`)

| Command | What it does |
| --- | --- |
| `npm ci` | Install the only dependency (ethers) |
| `node network.js setup` | Install Geth, prepare Ethash, create the accounts and initialise the 6 nodes |
| `node network.js start [pow\|poa]` | Start the nodes and link them with `admin_addPeer` |
| `node network.js status [pow\|poa]` | State, peers, block number and hash of each node |
| `powershell -ExecutionPolicy Bypass -File captures.ps1 pow` (or `poa`) | Screenshots of `admin.peers` and `eth.blockNumber` in the 3 consoles, saved in `results/network/captures/` (Windows) |
| `node network.js stop [pow\|poa]` | Stop the nodes; the chain is kept |
| `node network.js reset [pow\|poa]` | **Delete the chain** and its contracts, then restart from the genesis |
| `node measure.js pow` (or `poa`) | Block time, confirmation delay, CPU. Stop the other network first |
| `node resilience.js pow` (or `poa`) | Restart, disconnection, partition, stopped signers |
| `npm test` | Check the configuration (no node needed) |

Without a network name, `network.js` acts on both. PoW keeps three CPU cores busy: stop it when
you do not need it.

To open a console: `geth attach \\.\pipe\blockchain-tp-pow-1` (`poa` for the other network, 1 to 3
for the node). On Linux: `geth attach ~/.blockchain-tp/pow/node1/geth.ipc`.

## For the contract and the application

Data is in `%LOCALAPPDATA%\blockchain-tp` (Linux: `~/.blockchain-tp`), outside the repository. Set
`BLOCKCHAIN_TP_HOME` to change it.

| Account | Address | Use |
| --- | --- | --- |
| deployer | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | ADMIN |
| university | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | ISSUER |
| unauthorized | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | validation scenario 4 |

Each one has 1000 ETH in both genesis files. They are Hardhat's first three default accounts, so
Hardhat can use them with `accounts: { mnemonic: "test test test test test test test test test test test junk" }`.
The issuing page needs `keystore/university.json` from the data folder, with password `tp-blockchain`.

**These keys are public. Never use them outside this private network.**

To deploy the contract, see [contracts/README.md](../contracts/README.md): the script writes the
address in `app/web/config.json`. A `reset` deletes the contract, so it must then be deployed again.

## Design choices

- **Separate keys.** Clique must keep its signing key unlocked. That key has no ether and no
  contract role, so whoever reaches the RPC port cannot use it to issue a diploma.
- **Small RPC surface.** HTTP and P2P listen on 127.0.0.1 only, and HTTP exposes `eth,net,web3`.
  `admin` and `clique` are only reachable through the local IPC channel.
- **`admin_addPeer`, not `static-nodes.json`.** Geth 1.11 ignores that file. Node identities are fixed,
  so the enode addresses never change.
- **`--gcmode archive`.** On Windows a stopped node is killed. By default Geth keeps recent state in
  memory, so stopping all the nodes could lose recent blocks. Here each block is written to disk.
- **Forks up to London, no Shanghai.** Contracts must be compiled with `evmVersion: "paris"`.
- **PoW difficulty 0xc0000**, not the 0x400 of the earlier TP. With 0x400, blocks would first
  arrive in bursts. This value gave 8.4 s per block on our machine, the same order as the 5 s period of Clique.

## Reproduce the results

Each script writes in `results/network/`. Resilience tests can run on both networks at once, but
CPU measurements need one network at a time.

```
node network.js start
node resilience.js poa        # 3 minutes
node resilience.js pow        # 2 to 5 minutes, block times are random
powershell -ExecutionPolicy Bypass -File captures.ps1 pow
powershell -ExecutionPolicy Bypass -File captures.ps1 poa
node network.js stop poa
node measure.js pow --blocks 60   # after at least 60 blocks without disturbance
node network.js stop pow
node network.js start poa
node measure.js poa --blocks 30   # after at least 30 blocks
python plot.py                    # figures, needs matplotlib
```
