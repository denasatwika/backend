# Clean Start - Step by Step

Follow these exact steps to start everything fresh.

## Step 1: Start PostgreSQL Database

```bash
docker-compose up -d
```

Wait 3 seconds, then verify:
```bash
docker-compose ps
```

You should see the container running.

## Step 2: Run Migrations

```bash
# Connect to database and run migrations manually
docker exec -i login-wallet-backend-postgres-1 psql -U gonslali -d mybaliola-be < src/db/drizzle/0000_left_thor.sql
docker exec -i login-wallet-backend-postgres-1 psql -U gonslali -d mybaliola-be < src/db/drizzle/0001_powerful_the_fury.sql
docker exec -i login-wallet-backend-postgres-1 psql -U gonslali -d mybaliola-be < src/db/drizzle/0002_nice_starbolt.sql
docker exec -i login-wallet-backend-postgres-1 psql -U gonslali -d mybaliola-be < src/db/drizzle/0003_basic_leave_chain.sql
```

## Step 3: Seed Test Data

```bash
bun run script/seed-test-data.ts
```

## Step 4: Start Backend

```bash
bun run dev
```

Backend should start on port 8787 without errors.

## Step 5: In Another Terminal - Start Anvil

```bash
cd ../test-foundry
anvil --port 8545
```

## Step 6: In Another Terminal - Start Frontend

```bash
cd ../MyBaliola/test-fe/my-baliola
npm run dev
```

## Done!

Now you can:
1. Open http://localhost:3000
2. Connect your MetaMask (address: 0xf1b53f709a884ff6b5e3d85c24f569e16324cd41)
3. Submit a leave request!
