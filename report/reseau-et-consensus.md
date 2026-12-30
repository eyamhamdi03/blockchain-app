# Réseau blockchain, consensus et résilience

## 1. Architecture du réseau

Le réseau compte trois nœuds Geth, chacun tenu par un acteur différent. Chaque nœud possède sa propre copie de la chaîne, donc du registre des diplômes. Le recruteur interroge son nœud et ne dépend pas du serveur de l'université.

```mermaid
flowchart LR
  S[Scolarité<br/>page d'émission] -->|HTTP-RPC 8042 / 8142| U
  R[Recruteur<br/>page de vérification] -->|HTTP-RPC 8044 / 8144| V
  subgraph Réseau privé
    U[Nœud 1<br/>Université] <-->|P2P| M[Nœud 2<br/>Ministère]
    M <-->|P2P| V[Nœud 3<br/>Vérificateur]
    U <-->|P2P| V
  end
```

Deux réseaux distincts utilisent cette architecture, l'un en Proof of Work, l'autre en Proof of Authority.

| Nœud | Rôle en PoW | Rôle en PoA | RPC PoW / PoA | P2P PoW / PoA |
| --- | --- | --- | --- | --- |
| 1. Université | Mineur, émetteur | Signataire, émetteur | 8042 / 8142 | 30303 / 30313 |
| 2. Ministère | Mineur, témoin indépendant | Signataire, témoin indépendant | 8043 / 8143 | 30304 / 30314 |
| 3. Vérificateur | Mineur, lecture | Signataire, lecture | 8044 / 8144 | 30305 / 30315 |

En PoW, tout nœud peut miner : le poids de chacun dépend de sa puissance de calcul. En PoA, seuls les comptes inscrits dans le genesis peuvent signer un bloc. Le rôle dans le consensus est indépendant du rôle dans le contrat : seul le compte de l'université doit recevoir le rôle ISSUER.

## 2. Mise en place

### 2.1 Version de Geth

Nous utilisons Geth 1.11.6. Ethash n'est plus pris en charge à partir de la version 1.12, ni Clique à partir de la version 1.14. La même version sert donc aux deux réseaux, et l'écart mesuré vient du consensus et non du logiciel. L'installation est automatique et l'archive est contrôlée par son empreinte SHA-256.

### 2.2 Genesis

| Paramètre | PoW | PoA |
| --- | --- | --- |
| `chainId` et `networkid` | 42 | 43 |
| Moteur | `ethash` | `clique`, période 5 s, époque 30 000 |
| Difficulté initiale | `0xc0000` (786 432) | `0x1` |
| `extraData` | vide | 32 octets libres, 3 adresses de signataires triées, 65 octets de sceau |
| `gasLimit` | 30 000 000 | 30 000 000 |
| Évolutions actives | jusqu'à London, dès le bloc 0 | jusqu'à London, dès le bloc 0 |

Trois choix diffèrent du genesis des TP précédents :

- **Difficulté.** La valeur `0x400` du TP 1 est très faible : les premiers blocs arriveraient en rafale. La valeur retenue donne quelques secondes par bloc avec un thread par nœud, ce qui permet la comparaison avec la période de 5 s de Clique.
- **Évolutions.** Les contrats compilés pour `paris` ont besoin des évolutions allant jusqu'à London. Shanghai n'est pas activée, d'où l'absence de `PUSH0`.
- **Identifiants distincts.** Une transaction signée pour un réseau est refusée par l'autre.

### 2.3 Connexion et synchronisation

Les nœuds démarrent avec `--nodiscover` : ils ne se cherchent pas. Le script de démarrage appelle donc `admin_addPeer` dans les deux sens pour chaque paire de nœuds, puis attend que chacun compte deux pairs. L'adresse `enode` de chaque nœud est fixe, car sa clé P2P est fixe.

Les captures suivantes montrent la sortie de `eth.blockNumber`, le hash du dernier bloc et `admin.peers` dans la console de chaque nœud. Chaque nœud voit les deux autres.

| Réseau | Bloc | Hash, identique sur les trois nœuds |
| --- | --- | --- |
| PoW | 118 | `0x982ed4edd820d51c5c5243308e4aa394eaa0a38bf6ec659a6cb45a561d497039` |
| PoA | 168 | `0x4b9dbbb892be437acb16f44905c09d8096fba6a9dc047c9caa6aca3fa652df30` |

**PoW**

![PoW, nœud 1 (Université)](../results/network/captures/pow-node1-university.png)

![PoW, nœud 2 (Ministère)](../results/network/captures/pow-node2-ministry.png)

![PoW, nœud 3 (Vérificateur)](../results/network/captures/pow-node3-verifier.png)

**PoA**

![PoA, nœud 1 (Université)](../results/network/captures/poa-node1-university.png)

![PoA, nœud 2 (Ministère)](../results/network/captures/poa-node2-ministry.png)

![PoA, nœud 3 (Vérificateur)](../results/network/captures/poa-node3-verifier.png)

### 2.4 Mesures de sécurité du réseau

- RPC et P2P n'écoutent que sur `127.0.0.1`. HTTP n'expose que les modules `eth`, `net` et `web3`. Les modules `admin` et `clique` passent par le canal IPC local.
- Clique impose de garder déverrouillée la clé qui signe les blocs. Cette clé est distincte de celle de l'université, n'a pas d'ether et n'a aucun rôle dans le contrat. Un accès au port RPC ne permet donc pas d'émettre un diplôme.
- Les comptes sont ceux, publics, de Hardhat. Ils conviennent à un TP, jamais à un usage réel.

## 3. Comparaison des consensus

### 3.1 Protocole

| Condition | Valeur |
| --- | --- |
| Machine | Intel Core i7-11370H, 8 cœurs logiques, 16 Go de RAM, Windows 11 |
| Client | Geth 1.11.6, trois nœuds sur la même machine |
| PoW | Difficulté du genesis `0xc0000`, 1 thread de minage par nœud |
| PoA | Période Clique de 5 s, trois signataires |

Un seul réseau fonctionne pendant chaque mesure, pour ne pas mélanger les charges CPU.

- **Temps de bloc** : écart entre les horodatages de blocs successifs, à la seconde près.
- **Délai de confirmation** : temps entre l'envoi d'une transaction et l'obtention de son reçu. Vingt transactions sont envoyées à des instants aléatoires sur une minute. Un envoi toujours placé juste après un bloc fausserait la moyenne.
- **CPU** : 12 fenêtres de 5 s par nœud, en pourcentage d'un cœur logique.

Commandes : `node measure.js pow --blocks 60` et `node measure.js poa --blocks 30`.

### 3.2 Résultats

| Mesure (moyenne ± écart-type) | n | PoW | PoA |
| --- | --- | --- | --- |
| Temps entre deux blocs (s) | 60 / 30 | 8,4 ± 9,3 | 5,0 ± 0,0 |
| Minimum et maximum (s) | 60 / 30 | 1 à 47 | 5 à 5 |
| Confirmation vue par l'Université (s) | 20 | 8,7 ± 6,9 | 4,1 ± 1,3 |
| Confirmation vue par le Vérificateur (s) | 20 | 8,7 ± 6,9 | 4,1 ± 1,3 |
| CPU Université (% d'un cœur) | 12 | 102,5 ± 2,2 | 1,6 ± 1,0 |
| CPU Ministère (% d'un cœur) | 12 | 99,8 ± 1,4 | 0,2 ± 0,5 |
| CPU Vérificateur (% d'un cœur) | 12 | 102,3 ± 2,5 | 1,8 ± 1,2 |
| Blocs produits (Univ. / Min. / Vérif.) | 60 / 30 | 23 / 16 / 21 | 10 / 10 / 10 |

![Comparaison PoW et PoA](../results/network/consensus.png)

### 3.3 Interprétation

**Temps de bloc.** En PoW, l'écart-type est proche de la moyenne. C'est le comportement attendu : trouver un bloc est un tirage aléatoire sans mémoire, et l'intervalle suit à peu près une loi exponentielle. En PoA, le temps est fixé par la configuration, d'où une variation nulle à la seconde près. Les deux moyennes dépendent de réglages choisis, la difficulté et la période. La différence de régularité, elle, tient au mécanisme.

**Confirmation.** Une transaction PoA est confirmée en 6 s au plus dans nos mesures, contre 22 s en PoW. La moyenne PoA dépasse la demi-période de 2,5 s. Une explication probable est que Geth prépare le contenu du bloc à l'avance : une transaction arrivée trop tard attend le bloc suivant. Le Vérificateur voit le reçu presque en même temps que l'Université, car tous les nœuds sont sur la même machine.

**CPU.** Chaque mineur occupe un cœur entier en permanence, même sans transaction. Un signataire PoA reste sous 2 % en moyenne. Pour un registre de diplômes, où les émissions sont rares, ce calcul permanent n'apporte rien.

**Répartition.** Les signataires PoA produisent chacun un tiers des blocs. En PoW, la répartition est aléatoire et suit la puissance de calcul.

## 4. Résilience

Le script `resilience.js` exécute les mêmes tests sur les deux réseaux. Les fichiers `results/network/resilience-*.json` donnent à chaque étape le numéro et le hash du bloc de chaque nœud, ainsi que les transactions en attente.

![Hauteur de la chaîne pendant les tests](../results/network/resilience.png)

Un trou dans une courbe signifie que le nœud est arrêté.

### 4.1 Arrêt puis redémarrage

**Protocole.** Le processus du Vérificateur est tué. Une transaction est émise et trois blocs sont produits sans lui. Il est ensuite relancé et relié par `admin_addPeer`.

| Observation | PoW | PoA |
| --- | --- | --- |
| Bloc du Vérificateur au redémarrage | 46 | 97 |
| Bloc commun après synchronisation | 51 | 103 |
| Temps entre relance et synchronisation | 10,3 s | 10,4 s |
| Transaction manquée retrouvée | oui | oui |

**Interprétation.** Le nœud repart de son dernier bloc et récupère les blocs manquants auprès de ses pairs. Le délai proche de 10 s est le même pour les deux consensus. Il semble donc venir du cycle de synchronisation de Geth et non du consensus.

### 4.2 Déconnexion temporaire

**Protocole.** `admin_removePeer` retire le Ministère du réseau pendant 20 s sans l'arrêter, puis `admin_addPeer` le reconnecte.

| Observation | PoW | PoA |
| --- | --- | --- |
| Hauteur majorité / Ministère après 20 s | 53 / 52 | 107 / 104 |
| Convergence après reconnexion | 0,3 s | 0,3 s |
| Blocs du Ministère remplacés | 1 | 1 |

**Interprétation.** Un nœud isolé continue de travailler sur sa propre branche. Au retour, il abandonne ses blocs au profit de la chaîne de plus grande difficulté cumulée.

### 4.3 Partition et transactions en conflit

**Protocole.** Le réseau est coupé en deux : {Université, Ministère} et {Vérificateur}. Le même compte envoie, avec le même nonce, une transaction différente de chaque côté. Une seule peut survivre. Les nœuds sont reconnectés dès que la majorité a deux blocs d'avance.

| Observation | PoW | PoA |
| --- | --- | --- |
| Point de séparation | bloc 53 | bloc 107 |
| Hauteur majorité / minorité avant reconnexion | 59 / 57 | 110 / 108 |
| Transaction minoritaire incluse dans un bloc | oui | oui |
| Convergence après reconnexion | 0,3 s | 0,3 s |
| Blocs remplacés côté majorité | 0 | 0 |
| Blocs remplacés côté minorité | 4 (à partir du 54) | 1 (le 108) |
| Transaction majoritaire conservée | oui | oui |
| Transaction minoritaire conservée | **non** | **non** |

**Interprétation.** Le Vérificateur avait une transaction confirmée, qui a disparu après la réorganisation. Un diplôme émis du mauvais côté d'une partition subirait le même sort.

La profondeur du risque distingue les deux consensus :

- **PoW** : la branche minoritaire s'allonge tant que dure la partition. Le Vérificateur, seul, a même eu plus de blocs que la majorité pendant environ 25 s. Une reconnexion à ce moment aurait pu effacer les blocs de la majorité.
- **PoA** : avec trois signataires, un même compte ne peut signer qu'un bloc sur deux. Un nœud isolé produit donc au plus un bloc, puis s'arrête. Lors d'un essai précédent, le nœud isolé n'en avait produit aucun, car il avait signé un bloc juste avant la coupure.

**Conséquence pour l'application.** Attendre deux blocs après une émission suffit à écarter ce cas en PoA avec trois signataires. En PoW, aucun nombre de blocs ne donne de garantie absolue : le risque diminue seulement avec l'attente.

### 4.4 Arrêt de signataires (PoA)

| Signataires actifs | Observation |
| --- | --- |
| 3 sur 3 | Un bloc toutes les 5 s |
| 2 sur 3 | Les blocs continuent, 5 s en moyenne sur 5 blocs |
| 1 sur 3 | Un dernier bloc (117), puis aucun pendant 25 s ; la transaction reste en attente |
| Retour à 3 | La transaction en attente est incluse 25,4 s après la relance |

**Interprétation.** Clique exige plus de la moitié des signataires, soit deux sur trois. Le réseau tolère une panne, pas deux. Dans ce second cas l'écriture est bloquée, mais la lecture reste possible sur tout nœud actif : un recruteur peut toujours vérifier un diplôme déjà émis.

## 5. Bilan et limites

Pour ce projet, **PoA Clique est le meilleur choix**. Les acteurs sont connus, les blocs sont réguliers, la charge CPU est presque nulle et une réorganisation après partition reste limitée à un bloc avec trois signataires. En contrepartie, il faut faire confiance aux signataires et en garder deux actifs.

Limites de nos mesures :

- Les trois nœuds partagent une machine. La latence d'un vrai réseau n'est pas représentée.
- En PoW, les 20 transactions ont été incluses dans 6 blocs seulement. Elles ne sont pas indépendantes, et la moyenne de 8,7 s est moins précise que le nombre de transactions ne le suggère.
- Les deux premiers des 60 intervalles PoW recouvrent la fin du test de partition. Leur effet sur la moyenne est faible.
- La machine servait aussi à d'autres programmes pendant les mesures.
- Chaque test de résilience du tableau correspond à une exécution. En PoW, le nombre de blocs remplacés varie d'un essai à l'autre.
- Sous Windows, l'arrêt d'un nœud est brutal. Les nœuds utilisent `--gcmode archive`, qui écrit l'état de chaque bloc sur le disque.

Améliorations possibles : placer les nœuds sur des machines distinctes, ajouter des signataires pour tolérer plus de pannes, et afficher dans l'application le nombre de blocs écoulés depuis l'émission.
