#!/bin/bash

# Test that leave_chain_requests table is populated correctly after creating leave request

ANVIL_RPC="http://127.0.0.1:8545"
LEAVE_CORE="0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"

echo "====== Testing DB Sync ======"
echo ""
echo "Instructions:"
echo "1. Open frontend (http://localhost:3000)"
echo "2. Create a NEW leave request"
echo "3. Wait for transaction to complete"
echo "4. Press ENTER here to check if requestId was saved to DB"
echo ""
read -p "Press ENTER after creating a leave request..."

# Check recent RequestCreated events
echo "Checking recent RequestCreated events on LeaveCore..."
RECENT_EVENTS=$(cast logs --address $LEAVE_CORE --from-block 0 --to-block latest --rpc-url $ANVIL_RPC 2>/dev/null | grep -A5 "RequestCreated" | tail -20)

if [ -z "$RECENT_EVENTS" ]; then
  echo "❌ No RequestCreated events found on-chain"
  exit 1
fi

echo "✅ Found RequestCreated events on-chain"
echo ""

# Extract the most recent requestId from events
# Event signature: RequestCreated(bytes32 indexed requestId, address indexed requester)
# topics[0] = event signature
# topics[1] = requestId
# topics[2] = requester

LATEST_REQUEST_ID=$(cast logs --address $LEAVE_CORE --from-block 0 --to-block latest --rpc-url $ANVIL_RPC --json 2>/dev/null \
  | jq -r '.[].topics[1] // empty' | tail -1)

if [ -z "$LATEST_REQUEST_ID" ] || [ "$LATEST_REQUEST_ID" == "null" ]; then
  echo "❌ Could not extract requestId from events"
  exit 1
fi

echo "Latest on-chain requestId: $LATEST_REQUEST_ID"
echo ""

echo "Now checking if this requestId exists in leave_chain_requests table..."
echo "(You'll need to check the database manually)"
echo ""
echo "Expected query:"
echo "  SELECT * FROM leave_chain_requests WHERE request_id = '$LATEST_REQUEST_ID';"
echo ""
echo "If you see a row, then ✅ DB sync is working!"
echo "If no row found, then ❌ DB sync is broken"
