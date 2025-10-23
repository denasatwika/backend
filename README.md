## Login Wallet Backend

Backend service for managing employee wallets, authentication with Ethereum signatures, and approval workflows for overtime and leave requests. Built with Bun, Hono, and Drizzle ORM targeting a PostgreSQL database.

### Features
- Wallet-based login flow using nonce + signature verification with `viem` and cookie-based sessions.
- CRUD APIs for employees, departments, wallets, requests, approvals, and file uploads.
- Workflow automation for overtime and leave requests, including multi-stage approval tracking.
- OpenAPI 3.1 documentation served via Scalar UI (`/docs`) and JSON schema (`/openapi.json`).
- Seeder and database reset scripts to bootstrap demo data.

### Stack
- Runtime: Bun
- Framework: Hono (`@hono/zod-openapi`)
- Database: PostgreSQL with Drizzle ORM and `drizzle-kit`
- Auth: `jose` (JWT) + HTTP-only cookies
- Web3: `viem` for signature verification and Mandala RPC balance lookup

### Prerequisites
- [Bun](https://bun.sh) 1.2.20
- PostgreSQL 14+ (use Docker if preferred)

### Getting Started
1. **Install dependencies**
   ```sh
   bun install
   ```
2. **Configure environment**  
   Copy `.env.example` to `.env` and fill in the following variables (the `.env` file is git-ignored by default):

   | Variable | Description | Example |
   | -------- | ----------- | ------- |
   | `PORT` | HTTP port for the API | `8787` |
   | `DATABASE_URL` | Postgres connection string | `postgresql://user:pass@localhost:5432/login_wallet` |
   | `JWT_SECRET` | Symmetric key for signing auth cookies | generate a random base64 string |
   | `APP_ORIGIN` | Allowed frontend origin for CORS | `http://localhost:3000` |
   | `API_BASE_URL` | Public API base for docs (optional) | `http://localhost:8787` |
   | `NODE_ENV` | `development` or `production` | `development` |
   | `PINATA_JWT` or `PINATA_API_KEY`/`PINATA_API_SECRET` | Pinata credentials for uploads | _set according to your account_ |
   | `PINATA_GATEWAY_URL` | Custom gateway base (optional) | `https://your-gateway/ipfs` |
   | `MAX_ATTACHMENT_BYTES` | Upload size limit in bytes (optional) | `5242880` |

3. **Start PostgreSQL** (Docker example)
   ```sh
   docker compose up -d postgres
   ```

4. **Run database migrations**
   ```sh
   bun run db:migrate
   ```

5. **Seed sample data** (optional, helpful for demos)
   ```sh
   bun run db:seed
   ```

6. **Start the development server**
   ```sh
   bun run dev
   ```
   The API listens on `http://localhost:8787` by default.
   To see the documentations, go to `http://localhost:8787/docs`.

### Available Scripts
- `bun run dev` – start Hono with hot reload.
- `bun run db:migrate` – apply pending Drizzle migrations.
- `bun run db:generate:migration` – generate a new migration from schema changes.
- `bun run db:seed` – insert demo departments, employees, wallets, and requests.
- `bun run db:reset` – truncate tables; pass `soft` (default) or `full` (`bun run db:reset full`).
- `bun run db:studio` – open Drizzle Studio against the configured database.
