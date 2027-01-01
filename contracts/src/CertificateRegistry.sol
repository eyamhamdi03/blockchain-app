// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @notice Registry of diploma fingerprints. Only SHA-256 hashes and Merkle roots are stored,
/// never a PDF or personal data.
contract CertificateRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    enum Status {
        Unknown,
        Valid,
        Revoked
    }

    mapping(bytes32 hash => bool) private issued;
    mapping(bytes32 hash => bool) private revoked;
    mapping(bytes32 batchId => bytes32 root) public batchRoots;

    event DiplomaIssued(bytes32 indexed hash, address indexed issuer);
    event BatchIssued(bytes32 indexed batchId, bytes32 root, address indexed issuer);
    event DiplomaRevoked(bytes32 indexed hash, string reason, address indexed issuer);

    error ZeroValue();
    error AlreadyIssued(bytes32 hash);
    error BatchExists(bytes32 batchId);
    error AlreadyRevoked(bytes32 hash);
    error EmptyReason();

    constructor(address issuer) {
        if (issuer == address(0)) revert ZeroValue();
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ISSUER_ROLE, issuer);
    }

    function issue(bytes32 hash) external onlyRole(ISSUER_ROLE) {
        if (hash == 0) revert ZeroValue();
        if (issued[hash]) revert AlreadyIssued(hash);
        issued[hash] = true;
        emit DiplomaIssued(hash, msg.sender);
    }

    /// @param batchId keccak256 of the readable class label, e.g. "INSAT-GL-2026"
    function issueBatch(bytes32 batchId, bytes32 root) external onlyRole(ISSUER_ROLE) {
        if (batchId == 0 || root == 0) revert ZeroValue();
        if (batchRoots[batchId] != 0) revert BatchExists(batchId);
        batchRoots[batchId] = root;
        emit BatchIssued(batchId, root, msg.sender);
    }

    /// @notice Revokes one diploma, issued alone or in a batch. The rest of its batch stays valid.
    /// Batch members are not stored one by one, so the hash is not checked against the registry.
    /// @param reason Emitted in the event, not stored. It must not contain personal data.
    function revoke(bytes32 hash, string calldata reason) external onlyRole(ISSUER_ROLE) {
        if (hash == 0) revert ZeroValue();
        if (bytes(reason).length == 0) revert EmptyReason();
        if (revoked[hash]) revert AlreadyRevoked(hash);
        revoked[hash] = true;
        emit DiplomaRevoked(hash, reason, msg.sender);
    }

    function verify(bytes32 hash) external view returns (Status) {
        if (!issued[hash]) return Status.Unknown;
        return revoked[hash] ? Status.Revoked : Status.Valid;
    }

    function verifyBatch(bytes32 batchId, bytes32 hash, bytes32[] calldata proof) external view returns (Status) {
        bytes32 root = batchRoots[batchId];
        // Same leaf as StandardMerkleTree in the app. Hashing twice stops an inner node passing as a leaf.
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(hash))));
        if (root == 0 || !MerkleProof.verifyCalldata(proof, root, leaf)) return Status.Unknown;
        return revoked[hash] ? Status.Revoked : Status.Valid;
    }
}
