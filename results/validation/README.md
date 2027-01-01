# Validation scenarios

Results of the 8 validation scenarios of the project guide.

| Scenario | Where it is checked | Result |
| --- | --- | --- |
| 1. A diploma issued by the University node verifies from the Verifier node | `contracts/scripts/check-e2e.js`, verify page | [e2e-poa.json](e2e-poa.json) |
| 2. A modified PDF is rejected | same | same |
| 3. A revoked diploma shows as revoked | same | same |
| 4. An unauthorized account cannot issue | `check-e2e.js` | same |
| 5. A batch diploma verifies with its Merkle proof | `check-e2e.js`, verify page | same |
| 6. A modified Merkle proof is rejected | same | same |
| 7. A stopped node recovers the data after restarting | `network/resilience.js` | [../network/](../network/), report section 4.1 |
| 8. Partition, reconnection, reorganizations | `network/resilience.js` | [../network/](../network/), report section 4.3 |

## Verify page, PoA network, 2027-01-01

Page served by `npm start` in `app/`, opened at `http://localhost:8000`, network "PoA (Clique)".
Every status call went to the Verifier node (`http://127.0.0.1:8144`).

| Scenario | Diploma | Proof file | Page result |
| --- | --- | --- | --- |
| 1 | `data/single/diploma-11.pdf` | none | Valid |
| 5 | `diploma-01.pdf` | `diploma-01.json` | Valid |
| 2 | `diploma-01.pdf` with one extra byte | `diploma-01.json` | Unknown or invalid |
| 3 | `diploma-10.pdf` | `diploma-10.json` | Revoked |
| 6 | `diploma-02.pdf` | `diploma-03.json` | Unknown or invalid |
| – | `diploma-01.pdf` | none | Unknown or invalid, with the hint to add the proof file |

The last line is expected: a batch diploma is only known through its Merkle proof.
Screenshots for the report and the demo video are still to be taken.
