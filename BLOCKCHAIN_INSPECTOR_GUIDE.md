# Blockchain Inspector Guide

This guide shows you how to inspect what's happening on your local Anvil blockchain.

## Quick Start

### Using the Inspector Script

```bash
# Show all events
bun inspect-blockchain.ts events

# Show latest block number
bun inspect-blockchain.ts latest-block

# Show all leave requests
bun inspect-blockchain.ts all-requests

# Show specific request details
bun inspect-blockchain.ts request <requestId>

# Show transaction details
bun inspect-blockchain.ts tx <txHash>

# Check nonce for an address
bun inspect-blockchain.ts nonce 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

---

## Using Raw `cast` Commands

### View Latest Block
```bash
cast block-number --rpc-url http://127.0.0.1:8545
```

### View Block Details
```bash
cast block 3 --rpc-url http://127.0.0.1:8545
```

### View Transaction Receipt
```bash
cast receipt <txHash> --rpc-url http://127.0.0.1:8545
```

### View Transaction Details
```bash
cast tx <txHash> --rpc-url http://127.0.0.1:8545
```

### Query Contract State

#### Get Leave Request
```bash
cast call 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
  "getRequest(bytes32)" \
  "<requestId>" \
  --rpc-url http://127.0.0.1:8545
```

#### Get Forwarder Nonce
```bash
cast call 0x5FbDB2315678afecb367f032d93F642f64180aa3 \
  "getNonce(address)" \
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" \
  --rpc-url http://127.0.0.1:8545
```

#### Get Multisig State
```bash
cast call 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0 \
  "getRequestState(bytes32)" \
  "<requestId>" \
  --rpc-url http://127.0.0.1:8545
```

### View Event Logs

#### Get all LeaveCore events
```bash
cast logs \
  --address 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
  --from-block 0 \
  --to-block latest \
  --rpc-url http://127.0.0.1:8545
```

#### Get RequestCreated events
```bash
cast logs \
  "RequestCreated(bytes32,address,bytes32,uint256)" \
  --address 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
  --from-block 0 \
  --to-block latest \
  --rpc-url http://127.0.0.1:8545
```

#### Get MetaTxExecuted events from Forwarder
```bash
cast logs \
  "MetaTxExecuted(address,address,bytes4)" \
  --address 0x5FbDB2315678afecb367f032d93F642f64180aa3 \
  --from-block 0 \
  --to-block latest \
  --rpc-url http://127.0.0.1:8545
```

---

## Contract Addresses

- **GaslessForwarder**: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- **LeaveCore**: `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`
- **CompanyMultisig**: `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0`

---

## Event Signatures

### LeaveCore Events
- **RequestCreated**: `0xedbb0a12bf8c1bc9ab024f70c2390a584d599682454de9e1af56fb9b6c5c0161`
  - `RequestCreated(bytes32 indexed requestId, address indexed requester, bytes32 docHash, uint256 createdAt)`

- **RequestApproved**: Topic to be calculated
  - `RequestApproved(bytes32 indexed requestId)`

- **RequestExecuted**: Topic to be calculated
  - `RequestExecuted(bytes32 indexed requestId, uint256 executedAt)`

### Forwarder Events
- **MetaTxExecuted**: `0x0491df290a9f30c84a8ec819d32a50ff7c6c10fb51689dcbc7ccfb63ed90432f`
  - `MetaTxExecuted(address indexed relayer, address indexed signer, bytes4 indexed selector)`

### Multisig Events
- **ApprovalCollected**: Topic to be calculated
  - `ApprovalCollected(bytes32 indexed requestId, address indexed signer, uint8 indexed role, uint32 approvalCount)`

- **ThresholdReached**: Topic to be calculated
  - `ThresholdReached(bytes32 indexed requestId)`

---

## Request Status Codes

```typescript
enum Status {
  NONE = 0,
  CREATED = 1,
  PARTIALLY_APPROVED = 2,
  APPROVED = 3,
  EXECUTED = 4,
  REJECTED = 5
}
```

## Multisig Roles

```typescript
enum Role {
  NONE = 0,
  SUPERVISOR = 1,
  CHIEF = 2,
  HR = 3
}
```

---

## Example Workflow

### 1. Create a Leave Request

Submit from frontend → Check backend logs for transaction hash

### 2. View the Transaction
```bash
bun inspect-blockchain.ts tx <txHash>
```

### 3. Get the Request ID

Look for the RequestCreated event in the transaction logs, or check all requests:
```bash
bun inspect-blockchain.ts all-requests
```

### 4. Check Request Status
```bash
bun inspect-blockchain.ts request <requestId>
```

### 5. View All Events
```bash
bun inspect-blockchain.ts events
```

---

## Tips

1. **Transaction Hash**: Always save the transaction hash from successful submissions - you'll need it to trace what happened

2. **Request ID**: The requestId is generated as `keccak256(<db_record_id>:<signer_address>)` in the frontend

3. **Watch Logs**: Keep the backend running in a terminal to see transaction hashes in real-time

4. **Anvil Explorer**: For a GUI, consider running [Otterscan](https://github.com/otterscan/otterscan) pointed at your Anvil instance

5. **Reset State**: If you restart Anvil, all blockchain state is lost (unless you use `--state` flag)

---

## Troubleshooting

### No events showing up
- Make sure Anvil is running
- Check you're using the correct RPC URL (http://127.0.0.1:8545)
- Verify contracts are deployed at the expected addresses

### Transaction hash not found
- The transaction might not have been mined yet (wait a few seconds)
- Check if you're connected to the right Anvil instance

### Request not found
- Verify the requestId is correct (should be bytes32 format: 0x...)
- Make sure the transaction that created it was successful
