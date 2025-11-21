# Leave Request Meta-Transaction Implementation

## Overview

The leave request creation flow has been updated to use the proper meta-transaction pattern through `GaslessForwarder` → `LeaveCore.createRequest()`, matching the working approval flow architecture.

## Changes Made

### 1. Updated Leave Request Controller (`src/controllers/leave-requests.controller.ts`)

#### New Imports
```typescript
import { MetaTransactionService } from '../services/meta-transaction.service'
import { getEnv } from '../config/env'
import { keccak256, encodeAbiParameters, getAddress, type Address, type Hex } from 'viem'
import { encodeCreateRequest } from '../lib/chain/encode'
import { db } from '../db/db'
import { leaveRequests, wallets } from '../db/schema'
import { eq, and, isNull, desc, sql } from 'drizzle-orm'
```

#### Helper Function: `calculateDocHash()`
```typescript
function calculateDocHash(params: {
  leaveType: string
  startDate: string
  endDate: string
  leaveDays: number
  reason: string
}): Hex
```

Calculates a consistent hash of leave request data for on-chain verification.

#### Updated API Schemas

**Request Schema (LeaveMetaPrepareSchema)**
```typescript
{
  leaveRequestId: string (UUID)  // Database ID of the leave request
}
```

**Response Schema (LeaveMetaPrepareResponseSchema)**
```typescript
{
  domain: {
    name: "GaslessForwarder"
    version: "1"
    chainId: number
    verifyingContract: Address
  }
  types: {
    ForwardRequest: TypedDataField[]
  }
  primaryType: "ForwardRequest"
  message: {
    from: Address
    to: Address
    value: string
    gas: string
    nonce: string
    deadline: string
    dataHash: bytes32
  }
  request: SerializedForwardRequest
}
```

#### Updated Methods

**prepareMeta()**
1. Fetches leave request from database by `leaveRequestId`
2. Gets requester's wallet address
3. Calculates `onChainRequestId = keccak256(dbId:checksummedAddress)`
4. Calculates `docHash = keccak256(serialized leave data)`
5. Encodes `LeaveCore.createRequest(requestId, docHash)` calldata
6. Calls `MetaTransactionService.prepare()` to generate ForwardRequest
7. Returns EIP-712 typed data for wallet signing

**submitMeta()**
1. Accepts signed ForwardRequest
2. Submits via `MetaTransactionService.submit()` → GaslessForwarder
3. Updates `leave_requests` table with:
   - `blockchainTxHash`: Transaction hash
   - `blockchainStatus`: 'PENDING'
4. Returns transaction hash

### 2. Updated Leave Chain Service (`src/services/leave-chain.service.ts`)

- Removed `LeaveBookClient` import and usage
- Removed on-chain `processed()` checks (contract no longer has this function)
- Service still exists for backward compatibility but is no longer used by the controller

## API Flow

### Creating a Leave Request with Blockchain Recording

#### Step 1: Create Leave Request in Database
```bash
POST /leave-requests
{
  "requesterId": "uuid",
  "leaveType": "Cuti",
  "leaveStartDate": "2025-01-15",
  "leaveEndDate": "2025-01-17",
  "leaveDays": 3,
  "leaveReason": "Family vacation",
  "notes": "Optional notes"
}
```

**Response:**
```json
{
  "id": "db-uuid-here",
  "status": "PENDING",
  ...
}
```

#### Step 2: Prepare Meta-Transaction
```bash
POST /leave-requests/meta/prepare
{
  "leaveRequestId": "db-uuid-from-step-1"
}
```

**Response:**
```json
{
  "domain": {
    "name": "GaslessForwarder",
    "version": "1",
    "chainId": 4818,
    "verifyingContract": "0x5FbDB..."
  },
  "types": {
    "ForwardRequest": [...]
  },
  "primaryType": "ForwardRequest",
  "message": {
    "from": "0xRequesterAddress",
    "to": "0xe7f1...0512",  // LeaveCore address
    "value": "0",
    "gas": "500000",
    "nonce": "0",
    "deadline": "1234567890",
    "dataHash": "0x..."
  },
  "request": {
    "from": "0xRequesterAddress",
    "to": "0xe7f1...0512",
    "value": "0",
    "gas": "500000",
    "nonce": "0",
    "deadline": "1234567890",
    "data": "0x..."  // Encoded LeaveCore.createRequest() call
  }
}
```

#### Step 3: Sign with Wallet (Frontend)
```javascript
// Using wagmi or viem
import { signTypedData } from 'wagmi/actions'

const signature = await signTypedData({
  domain: response.domain,
  types: response.types,
  primaryType: response.primaryType,
  message: response.message
})
```

#### Step 4: Submit Signed Transaction
```bash
POST /leave-requests/meta/submit
{
  "request": {
    "from": "0xRequesterAddress",
    "to": "0xe7f1...0512",
    "value": "0",
    "gas": "500000",
    "nonce": "0",
    "deadline": "1234567890",
    "data": "0x..."
  },
  "signature": "0x..."
}
```

**Response:**
```json
{
  "txHash": "0x123abc..."
}
```

## Smart Contract Interaction

### On-Chain Request ID Calculation
```typescript
const onChainRequestId = keccak256(
  encodeAbiParameters(
    [{ name: 'dbId', type: 'string' }, { name: 'address', type: 'address' }],
    [leaveRequest.id, requesterAddress]
  )
)
```

### Document Hash Calculation
```typescript
const docHash = keccak256(
  encodeAbiParameters(
    [
      { name: 'leaveType', type: 'string' },
      { name: 'startDate', type: 'string' },
      { name: 'endDate', type: 'string' },
      { name: 'leaveDays', type: 'uint256' },
      { name: 'reason', type: 'string' },
    ],
    [leaveType, startDate, endDate, BigInt(leaveDays), reason]
  )
)
```

### LeaveCore.createRequest Call
```solidity
function createRequest(bytes32 requestId, bytes32 docHash) external
```

This function:
1. Extracts original signer from ForwarderContext (`_msgSender()`)
2. Stores request with status `PENDING`
3. Emits `RequestCreated(requestId, requester, docHash)`

## Database Schema

### leave_requests table
```sql
- id: uuid (primary key)
- requesterId: uuid
- leaveType: enum
- leaveStartDate: date
- leaveEndDate: date
- leaveDays: integer
- leaveReason: text
- status: enum (PENDING, APPROVED, REJECTED, CANCELLED)
- blockchainTxHash: varchar(66)      -- Transaction hash from submit
- blockchainStatus: varchar(50)      -- PENDING, CONFIRMED, FAILED
- createdAt: timestamp
- updatedAt: timestamp
```

## Frontend Integration Guide

### Install Dependencies
```bash
npm install viem wagmi
```

### Example React Hook
```typescript
import { useSignTypedData } from 'wagmi'
import { useState } from 'react'

export function useCreateLeaveRequest() {
  const { signTypedDataAsync } = useSignTypedData()
  const [loading, setLoading] = useState(false)

  async function createLeaveRequest(params: {
    requesterId: string
    leaveType: string
    leaveStartDate: string
    leaveEndDate: string
    leaveDays: number
    leaveReason: string
  }) {
    setLoading(true)
    try {
      // Step 1: Create DB record
      const dbResponse = await fetch('http://localhost:8787/leave-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      })
      const { id: leaveRequestId } = await dbResponse.json()

      // Step 2: Prepare meta-tx
      const prepareResponse = await fetch('http://localhost:8787/leave-requests/meta/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leaveRequestId })
      })
      const typedData = await prepareResponse.json()

      // Step 3: Sign with wallet
      const signature = await signTypedDataAsync({
        domain: typedData.domain,
        types: typedData.types,
        primaryType: typedData.primaryType,
        message: typedData.message
      })

      // Step 4: Submit
      const submitResponse = await fetch('http://localhost:8787/leave-requests/meta/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: typedData.request,
          signature
        })
      })
      const { txHash } = await submitResponse.json()

      return { leaveRequestId, txHash }
    } finally {
      setLoading(false)
    }
  }

  return { createLeaveRequest, loading }
}
```

## Testing

### Manual Test with curl

```bash
# 1. Create leave request
LEAVE_ID=$(curl -X POST http://localhost:8787/leave-requests \
  -H "Content-Type: application/json" \
  -d '{
    "requesterId": "your-employee-uuid",
    "leaveType": "Cuti",
    "leaveStartDate": "2025-01-15",
    "leaveEndDate": "2025-01-17",
    "leaveDays": 3,
    "leaveReason": "Family vacation"
  }' | jq -r '.id')

# 2. Prepare meta-tx
curl -X POST http://localhost:8787/leave-requests/meta/prepare \
  -H "Content-Type: application/json" \
  -d "{\"leaveRequestId\": \"$LEAVE_ID\"}" | jq

# 3. Sign with wallet (use frontend or cast)
# 4. Submit signed transaction
```

## Next Steps (Not Implemented Yet)

### Event Listener for LeaveCore
Create a worker to listen for `RequestCreated` events and update the database:

```typescript
// src/workers/leavecore-event-watcher.ts
import { publicClient } from '../lib/chain-client'
import { db } from '../db/db'

publicClient.watchContractEvent({
  address: LEAVE_CORE_ADDRESS,
  abi: leaveCoreAbi,
  eventName: 'RequestCreated',
  onLogs: async (logs) => {
    for (const log of logs) {
      const { requestId, requester, docHash } = log.args
      // Update database: blockchainStatus = 'CONFIRMED'
      await updateLeaveRequestStatus(requestId, 'CONFIRMED')
    }
  }
})
```

### Approval Flow Integration
After LeaveCore.createRequest() succeeds:
1. Approvers submit approvals via CompanyMultisig.submitRequest()
2. When threshold reached, admin calls LeaveCore.markApproved()
3. Finally, LeaveCore.execute() to finalize

## Environment Variables Required

```env
LEAVE_CORE_ADDRESS=0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512
FORWARDER_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3
COMPANY_MULTISIG_ADDRESS=0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0
RELAYER_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
RPC_URL=http://127.0.0.1:8545
CHAIN_ID=31337
EIP712_CHAIN_ID=4818
```

## Troubleshooting

### Error: "Leave request not found"
- Ensure you're using the correct `leaveRequestId` from Step 1
- Check that the leave request exists in the database

### Error: "Requester wallet not found"
- Ensure the employee has a wallet record in the `wallets` table
- Wallet address must be associated with the requester's `employeeId`

### Error: "Signature verification failed"
- Ensure the wallet signing matches the requester's address
- Check that domain, types, and message are exactly as provided by `/meta/prepare`
- Verify chainId matches (EIP712_CHAIN_ID = 4818)

### Error: "Invalid nonce"
- Nonce is managed by GaslessForwarder contract
- Each wallet has an incrementing nonce
- If transaction fails, nonce doesn't increment - retry with same prepare response

## Architecture Comparison

### OLD (SimpleLeaveBook - Deprecated)
```
User → DB → Sign LeaveLog → Backend Worker → SimpleLeaveBook.recordLeave()
```

### NEW (Current Implementation)
```
User → DB → Sign ForwardRequest → GaslessForwarder → LeaveCore.createRequest()
                                                    → CompanyMultisig.submitRequest()
                                                    → LeaveCore.markApproved()
                                                    → LeaveCore.execute()
```

## Files Modified

1. `/src/controllers/leave-requests.controller.ts` - Rewrote prepareMeta() and submitMeta()
2. `/src/services/leave-chain.service.ts` - Removed LeaveBookClient dependency
3. `/src/lib/chain/encode.ts` - Already had encodeCreateRequest() function

## Files NOT Modified (Intentional)

- Approval flow routes and controllers - Already working correctly
- Frontend - Needs separate update (see integration guide above)
- Smart contracts - No changes needed
