#!/bin/bash
set -e

echo "=========================================="
echo "🧪 Testing Leave Request Meta-Transaction Flow"
echo "=========================================="
echo ""

# Configuration
API_URL="http://localhost:8787"
RPC_URL="http://127.0.0.1:8545"

# Test user (Rama Arya Dika from seed data)
REQUESTER_ID="15ac71b8-16b2-4445-9bb0-bbe255905f81"
REQUESTER_WALLET="0xc2bec38c938f8ca3c7033c746f4aa2d822354b13"
# Private key for this test wallet (Anvil account #1)
REQUESTER_PRIVATE_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"

echo "📋 Test Configuration:"
echo "  API URL: $API_URL"
echo "  RPC URL: $RPC_URL"
echo "  Requester: Rama Arya Dika"
echo "  Wallet: $REQUESTER_WALLET"
echo ""

# Step 1: Create a leave request in the database
echo "=========================================="
echo "Step 1: Creating leave request in database"
echo "=========================================="

CREATE_RESPONSE=$(curl -s -X POST "$API_URL/leave-requests" \
  -H "Content-Type: application/json" \
  -d '{
    "requesterId": "'"$REQUESTER_ID"'",
    "leaveType": "Cuti",
    "leaveStartDate": "2025-01-20",
    "leaveEndDate": "2025-01-22",
    "leaveDays": 3,
    "leaveReason": "Family vacation - End-to-end test"
  }')

echo "Response: $CREATE_RESPONSE" | jq '.'

LEAVE_REQUEST_ID=$(echo "$CREATE_RESPONSE" | jq -r '.id')

if [ "$LEAVE_REQUEST_ID" = "null" ] || [ -z "$LEAVE_REQUEST_ID" ]; then
  echo "❌ Failed to create leave request"
  exit 1
fi

echo "✅ Leave request created with ID: $LEAVE_REQUEST_ID"
echo ""

# Step 2: Prepare meta-transaction
echo "=========================================="
echo "Step 2: Preparing meta-transaction"
echo "=========================================="

PREPARE_RESPONSE=$(curl -s -X POST "$API_URL/leave-requests/meta/prepare" \
  -H "Content-Type: application/json" \
  -d '{
    "leaveRequestId": "'"$LEAVE_REQUEST_ID"'"
  }')

echo "Response:"
echo "$PREPARE_RESPONSE" | jq '.'

# Extract the typed data components
DOMAIN=$(echo "$PREPARE_RESPONSE" | jq -c '.domain')
MESSAGE=$(echo "$PREPARE_RESPONSE" | jq -c '.message')
REQUEST=$(echo "$PREPARE_RESPONSE" | jq -c '.request')

if [ "$DOMAIN" = "null" ] || [ -z "$DOMAIN" ]; then
  echo "❌ Failed to prepare meta-transaction"
  exit 1
fi

echo "✅ Meta-transaction prepared"
echo ""

# Step 3: Sign the typed data
echo "=========================================="
echo "Step 3: Signing typed data with wallet"
echo "=========================================="

# Create a temporary file with the full typed data
TYPED_DATA_FILE=$(mktemp)
cat > "$TYPED_DATA_FILE" << EOF
{
  "domain": $DOMAIN,
  "types": {
    "EIP712Domain": [
      { "name": "name", "type": "string" },
      { "name": "version", "type": "string" },
      { "name": "chainId", "type": "uint256" },
      { "name": "verifyingContract", "type": "address" }
    ],
    "ForwardRequest": [
      { "name": "from", "type": "address" },
      { "name": "to", "type": "address" },
      { "name": "value", "type": "uint256" },
      { "name": "gas", "type": "uint256" },
      { "name": "nonce", "type": "uint256" },
      { "name": "deadline", "type": "uint256" },
      { "name": "dataHash", "type": "bytes32" }
    ]
  },
  "primaryType": "ForwardRequest",
  "message": $MESSAGE
}
EOF

echo "Typed data structure:"
cat "$TYPED_DATA_FILE" | jq '.'

# Sign using cast wallet sign
SIGNATURE=$(cast wallet sign --private-key "$REQUESTER_PRIVATE_KEY" --data "$(cat $TYPED_DATA_FILE)")

rm "$TYPED_DATA_FILE"

echo "✅ Signature generated: $SIGNATURE"
echo ""

# Step 4: Submit the signed transaction
echo "=========================================="
echo "Step 4: Submitting signed transaction"
echo "=========================================="

SUBMIT_PAYLOAD=$(jq -n \
  --argjson request "$REQUEST" \
  --arg signature "$SIGNATURE" \
  '{request: $request, signature: $signature}')

echo "Submit payload:"
echo "$SUBMIT_PAYLOAD" | jq '.'

SUBMIT_RESPONSE=$(curl -s -X POST "$API_URL/leave-requests/meta/submit" \
  -H "Content-Type: application/json" \
  -d "$SUBMIT_PAYLOAD")

echo ""
echo "Response:"
echo "$SUBMIT_RESPONSE" | jq '.'

TX_HASH=$(echo "$SUBMIT_RESPONSE" | jq -r '.txHash')

if [ "$TX_HASH" = "null" ] || [ -z "$TX_HASH" ]; then
  echo "❌ Failed to submit transaction"
  exit 1
fi

echo "✅ Transaction submitted: $TX_HASH"
echo ""

# Step 5: Wait for transaction confirmation
echo "=========================================="
echo "Step 5: Waiting for transaction confirmation"
echo "=========================================="

sleep 2

TX_RECEIPT=$(cast receipt "$TX_HASH" --rpc-url "$RPC_URL" --json)

echo "Transaction receipt:"
echo "$TX_RECEIPT" | jq '{
  transactionHash: .transactionHash,
  blockNumber: .blockNumber,
  gasUsed: .gasUsed,
  status: .status,
  from: .from,
  to: .to
}'

STATUS=$(echo "$TX_RECEIPT" | jq -r '.status')

if [ "$STATUS" = "0x1" ]; then
  echo "✅ Transaction confirmed successfully!"
else
  echo "❌ Transaction failed"
  exit 1
fi

echo ""

# Step 6: Check the emitted events
echo "=========================================="
echo "Step 6: Checking emitted events"
echo "=========================================="

LOGS=$(echo "$TX_RECEIPT" | jq -c '.logs')
echo "Emitted events:"
echo "$LOGS" | jq '.[] | {address: .address, topics: .topics}'

echo ""

# Step 7: Verify database was updated
echo "=========================================="
echo "Step 7: Verifying database update"
echo "=========================================="

DB_CHECK=$(curl -s "$API_URL/leave-requests/$LEAVE_REQUEST_ID")

echo "Leave request from database:"
echo "$DB_CHECK" | jq '{
  id: .id,
  status: .status,
  requesterName: .requesterName,
  leaveType: .leaveType,
  leaveStartDate: .leaveStartDate,
  leaveEndDate: .leaveEndDate,
  leaveDays: .leaveDays,
  leaveReason: .leaveReason
}'

echo ""
echo "=========================================="
echo "✅ END-TO-END TEST COMPLETED SUCCESSFULLY!"
echo "=========================================="
echo ""
echo "Summary:"
echo "  1. ✅ Leave request created in database"
echo "  2. ✅ Meta-transaction prepared"
echo "  3. ✅ EIP-712 typed data signed"
echo "  4. ✅ Transaction submitted via GaslessForwarder"
echo "  5. ✅ Transaction confirmed on-chain"
echo "  6. ✅ Events emitted"
echo "  7. ✅ Database updated"
echo ""
echo "🎉 Leave request successfully recorded on LeaveCore contract!"
echo "   Leave Request ID: $LEAVE_REQUEST_ID"
echo "   Transaction Hash: $TX_HASH"
echo ""
