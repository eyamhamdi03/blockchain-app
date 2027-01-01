| Diplômes | Un par un : transactions | Un par un : gas total | Un par un : gas par diplôme | Lot Merkle : gas total | Lot Merkle : gas par diplôme | Économie |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 48 228 | 48 228 | 48 910 | 48 910 | -1,4 % |
| 10 | 10 | 482 280 | 48 228 | 48 910 | 4 891 | 89,9 % |
| 50 | 50 | 2 411 316 | 48 226 | 48 898 | 978 | 98,0 % |
| 100 | 100 | 4 822 572 | 48 226 | 48 898 | 489 | 99,0 % |

| Opération de référence | Gas |
| --- | ---: |
| Déploiement du contrat | 701 333 |
| `revoke` (motif de 26 octets) | 50 073 |
| `verify` (estimateGas, diplôme valide) | 26 314 |
| `verifyBatch` (estimateGas, lot de 1, preuve de 0 nœud) | 27 806 |
| `verifyBatch` (estimateGas, lot de 10, preuve de 3 à 4 nœuds) | 30 065 à 30 844 |
| `verifyBatch` (estimateGas, lot de 50, preuve de 5 à 6 nœuds) | 31 557 à 32 342 |
| `verifyBatch` (estimateGas, lot de 100, preuve de 6 à 7 nœuds) | 32 272 à 33 097 |

Mesuré le 2027-01-01 : Hardhat 3.25.0, réseau simulé (hardfork london), solc 0.8.28, evmVersion paris, optimiseur 200 runs.
