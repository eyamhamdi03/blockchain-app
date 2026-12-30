// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

// Test only, do not deploy
contract MockRegistry {
    enum Status { Unknown, Valid, Revoked }

    address private immutable issuer = msg.sender;
    mapping(bytes32 => bool) private issued;
    mapping(bytes32 => bool) private revoked;
    mapping(bytes32 => bytes32) private roots;

    modifier onlyIssuer() {
        require(msg.sender == issuer, "not issuer");
        _;
    }

    function issue(bytes32 hash) external onlyIssuer {
        require(!issued[hash], "already issued");
        issued[hash] = true;
    }

    function issueBatch(bytes32 batchId, bytes32 root) external onlyIssuer {
        require(roots[batchId] == 0, "batch exists");
        roots[batchId] = root;
    }

    function revoke(bytes32 hash, string calldata) external onlyIssuer {
        revoked[hash] = true;
    }

    function verify(bytes32 hash) external view returns (Status) {
        if (!issued[hash]) return Status.Unknown;
        return revoked[hash] ? Status.Revoked : Status.Valid;
    }

    function verifyBatch(bytes32 batchId, bytes32 hash, bytes32[] calldata proof) external view returns (Status) {
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(hash))));
        bytes32 root = roots[batchId];
        if (root == 0 || !MerkleProof.verifyCalldata(proof, root, leaf)) return Status.Unknown;
        return revoked[hash] ? Status.Revoked : Status.Valid;
    }
}
