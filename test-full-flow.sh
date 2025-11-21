#!/bin/bash

# Test full leave request flow 10 times
# 1. Create leave request on-chain
# 2. Approve with SUPERVISOR

ANVIL_RPC="http://127.0.0.1:8545"
API_BASE="http://localhost:8787"

# Accounts from Anvil
REQUESTER_KEY="0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" # Account 2
REQUESTER_ADDR="0xf1b53f709A884fF6b5E3d85C24F569E16324CD41"
SUPERVISOR_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" # Account 3
SUPERVISOR_ADDR="0xc2BEc38c938F8CA3C7033C746f4AA2D822354B13"

# Contract addresses
LEAVE_CORE="0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"
COMPANY_MULTISIG="0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"

SUCCESS_COUNT=0
FAIL_COUNT=0

for i in {1..10}; do
  echo "====== Test Run $i/10 ======"

  # Check on-chain request count before
  BEFORE_COUNT=$(cast call $COMPANY_MULTISIG "totalRequests()" --rpc-url $ANVIL_RPC 2>/dev/null || echo "0")
  echo "Requests on-chain before: $BEFORE_COUNT"

  # Generate unique leave reason
  REASON="Test leave request #$i - $(date +%s)"
  START_DATE="2025-12-01"
  END_DATE="2025-12-05"

  echo "Creating leave request with reason: $REASON"

  # Create leave request via API (this will create on-chain automatically)
  # Note: This requires the requester to be registered in DB with wallet
  # For now, just verify that new requests can be created and approved on-chain

  # Generate requestId manually for testing
  REQUEST_ID=$(cast keccak "test-request-$i-$(date +%s)")
  DOC_HASH=$(cast keccak "doc-hash-$i")

  echo "Creating request on-chain: $REQUEST_ID"

  # Create request on LeaveCore via Requester wallet
  TX_HASH=$(cast send $LEAVE_CORE \
    "createRequest(bytes32,bytes32)" \
    $REQUEST_ID \
    $DOC_HASH \
    --private-key $REQUESTER_KEY \
    --rpc-url $ANVIL_RPC \
    --json 2>/dev/null | jq -r '.transactionHash')

  if [ -z "$TX_HASH" ] || [ "$TX_HASH" == "null" ]; then
    echo "❌ Failed to create request on-chain"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  echo "✅ Request created on-chain: $TX_HASH"
  sleep 1

  # Approve with SUPERVISOR
  echo "Approving with SUPERVISOR..."

  APPROVE_TX=$(cast send $COMPANY_MULTISIG \
    "collectApproval(bytes32,address,uint8)" \
    $REQUEST_ID \
    $SUPERVISOR_ADDR \
    1 \
    --private-key $SUPERVISOR_KEY \
    --rpc-url $ANVIL_RPC \
    --json 2>/dev/null | jq -r '.transactionHash')

  if [ -z "$APPROVE_TX" ] || [ "$APPROVE_TX" == "null" ]; then
    echo "❌ Failed to approve request"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  echo "✅ Approval successful: $APPROVE_TX"

  # Verify approval count
  APPROVAL_COUNT=$(cast call $COMPANY_MULTISIG "getApprovalCount(bytes32)" $REQUEST_ID --rpc-url $ANVIL_RPC 2>/dev/null)
  echo "Approval count: $APPROVAL_COUNT"

  if [ "$APPROVAL_COUNT" == "1" ]; then
    echo "✅ Test $i PASSED"
    SUCCESS_COUNT=$((SUCCESS_COUNT + 1))
  else
    echo "❌ Test $i FAILED - approval count mismatch"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi

  echo ""
  sleep 1
done

echo "====== Test Summary ======"
echo "✅ Passed: $SUCCESS_COUNT/10"
echo "❌ Failed: $FAIL_COUNT/10"

if [ $SUCCESS_COUNT -eq 10 ]; then
  echo "🎉 ALL TESTS PASSED!"
  exit 0
else
  echo "⚠️  Some tests failed"
  exit 1
fi
