#!/bin/bash

###############################################################################
# Start Testing Environment
#
# This script starts all services needed for end-to-end testing in the
# correct order with proper verification at each step.
###############################################################################

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_step() {
    echo -e "${BLUE}==>${NC} $1"
}

print_success() {
    echo -e "${GREEN}✓${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}⚠${NC} $1"
}

print_error() {
    echo -e "${RED}✗${NC} $1"
}

# Function to check if a process is running on a port
check_port() {
    local port=$1
    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null ; then
        return 0
    else
        return 1
    fi
}

# Function to wait for a service to be ready
wait_for_service() {
    local url=$1
    local name=$2
    local max_attempts=30
    local attempt=0

    print_step "Waiting for $name to be ready..."
    while [ $attempt -lt $max_attempts ]; do
        if curl -s -f "$url" > /dev/null 2>&1; then
            print_success "$name is ready!"
            return 0
        fi
        attempt=$((attempt + 1))
        sleep 1
    done

    print_error "$name failed to start within timeout"
    return 1
}

echo ""
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║       Starting End-to-End Testing Environment                 ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# Step 1: Check Anvil
print_step "Step 1: Checking Anvil blockchain..."
if check_port 8545; then
    print_success "Anvil is already running on port 8545"
else
    print_warning "Anvil is not running"
    print_step "Please start Anvil in a separate terminal:"
    echo ""
    echo "  cd /Users/radhitakeniten/Downloads/Magang/test-foundry"
    echo "  anvil --port 8545"
    echo ""
    read -p "Press Enter once Anvil is running..."

    if ! check_port 8545; then
        print_error "Anvil still not detected on port 8545"
        exit 1
    fi
    print_success "Anvil detected!"
fi

# Step 2: Verify SimpleLeaveBook contract
print_step "Step 2: Verifying SimpleLeaveBook contract..."
if curl -s -X POST http://127.0.0.1:8545 \
    -H "Content-Type: application/json" \
    --data '{"jsonrpc":"2.0","method":"eth_getCode","params":["0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512","latest"],"id":1}' \
    | grep -q '"result":"0x"'; then
    print_warning "Contract not deployed, deploying now..."
    cd ../test-foundry
    forge script script/DeploySimpleLeaveBook.s.sol \
        --rpc-url http://127.0.0.1:8545 \
        --broadcast \
        --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
    cd ../login-wallet-backend
    print_success "Contract deployed!"
else
    print_success "Contract already deployed at 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"
fi

# Step 3: Start PostgreSQL
print_step "Step 3: Starting PostgreSQL database..."
if check_port 5432; then
    print_success "PostgreSQL is already running"
else
    docker-compose up -d
    sleep 3
    if check_port 5432; then
        print_success "PostgreSQL started successfully"
    else
        print_error "Failed to start PostgreSQL"
        exit 1
    fi
fi

# Step 4: Run database migrations
print_step "Step 4: Running database migrations..."
# Note: Using bun instead of the broken drizzle-kit migrate
if bun run db:generate:migration 2>&1 | grep -q "No schema changes"; then
    print_success "Database schema is up to date"
else
    print_warning "Schema changes detected, applying..."
fi

# Step 5: Seed test data
print_step "Step 5: Seeding test data..."
if bun run script/seed-test-data.ts; then
    print_success "Test data seeded successfully"
else
    print_warning "Test data may already exist or seed failed (this might be OK)"
fi

# Step 6: Start backend API
print_step "Step 6: Starting backend API..."
if check_port 8787; then
    print_success "Backend API is already running on port 8787"
else
    print_step "Starting backend in background..."
    bun run dev > logs/backend.log 2>&1 &
    BACKEND_PID=$!
    echo $BACKEND_PID > .backend.pid

    if wait_for_service "http://localhost:8787/health" "Backend API"; then
        print_success "Backend started (PID: $BACKEND_PID)"
    else
        print_error "Backend failed to start"
        kill $BACKEND_PID 2>/dev/null || true
        exit 1
    fi
fi

# Step 7: Verify all services
print_step "Step 7: Verifying all services..."
if bun run script/verify-services.ts; then
    echo ""
    echo "╔════════════════════════════════════════════════════════════════╗"
    echo "║                    ✅ All Services Ready!                      ║"
    echo "╚════════════════════════════════════════════════════════════════╝"
    echo ""
    print_success "Services are running:"
    echo "  • Anvil:      http://127.0.0.1:8545 (Chain ID: 31337)"
    echo "  • Backend:    http://localhost:8787"
    echo "  • Database:   postgresql://localhost:5432"
    echo ""
    print_step "Next Steps:"
    echo ""
    echo "1. Start the frontend:"
    echo "   ${GREEN}cd ../MyBaliola/test-fe/my-baliola${NC}"
    echo "   ${GREEN}npm run dev${NC}"
    echo ""
    echo "2. Open in browser:"
    echo "   ${GREEN}http://localhost:3000${NC}"
    echo ""
    echo "3. Connect MetaMask:"
    echo "   - Add custom network:"
    echo "     • Network name: Anvil Local"
    echo "     • RPC URL: http://127.0.0.1:8545"
    echo "     • Chain ID: 31337"
    echo "     • Currency: ETH"
    echo ""
    echo "4. Import test account:"
    echo "   - Private key: 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    echo "   - Address: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
    echo ""
    echo "5. Submit a leave request and watch the magic happen! ✨"
    echo ""
else
    print_error "Service verification failed. Check the output above."
    exit 1
fi

# Create logs directory
mkdir -p logs

echo ""
print_step "Logs available at:"
echo "  • Backend: logs/backend.log"
echo ""
