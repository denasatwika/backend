// src/index.ts
import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { cors } from "hono/cors";

import { getEnv } from "./config/env";
import { registerErrorHandler } from "./middleware/error-handler";
import { registerDepartmentRoutes } from "./routes/department";
import type { AuthVariables } from "./types/hono";
import { registerEmployeeRoutes } from "./routes/employee";
import { registerWalletRoutes } from "./routes/wallet";
import { registerRequestRoutes } from "./routes/requests";
import { registerAuthRoutes } from "./routes/auth";
import { registerOvertimeRequestRoutes } from "./routes/overtime-requests";
import { registerLeaveRequestRoutes } from "./routes/leave-requests";
import { registerApprovalRoutes } from "./routes/approvals";
import { registerUploadRoutes } from "./routes/uploads";
import { registerAdminDashboardRoutes } from "./routes/admin-dashboard";
import { registerMetaRoutes } from "./routes/meta";
import { registerAttendanceRoutes } from "./routes/attendance";
import { registerMultisigApprovalsRoutes } from "./routes/multisig-approvals";
import { registerBlockchainSyncRoutes } from "./routes/blockchain-sync";
import { registerWebSocketRoutes } from "./routes/websocket";
import { BlockchainEventListenerService } from "./services/blockchain-event-listener.service";
import { websocketService } from "./services/websocket.service";
import { createServer } from "http";

//Documents Feature
import { pinoLogger } from "./middleware/logger-handler";
import { documentsUploadRoutes } from "./routes/documents-upload";
import { documentsUpdateRoutes } from "./routes/documents-update";
import { documentsGetDeleteRoutes } from "./routes/documents-get-delete";

import { registerSignerSessionRoutes } from "./routes/signer-session";
import { signerUploadSignatureRoutes } from "./routes/signer-upload-signature";
import { signerGetSignatureRoutes } from "./routes/signer-get-signature";

import { signerGetDeleteRoutes } from "./routes/signer-get-delete";

const env = getEnv();

// Start blockchain event listener for automatic sync
const eventListener = new BlockchainEventListenerService();
eventListener.start().catch((error) => {
  console.error("[Startup] Failed to start blockchain event listener:", error);
});

// Graceful shutdown
if (typeof process !== "undefined" && typeof process.on === "function") {
  let stopped = false;
  const shutdown = () => {
    if (stopped) return;
    stopped = true;
    eventListener.stop();
    websocketService.shutdown();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const app = new OpenAPIHono<{ Variables: AuthVariables }>();

// CORS configuration
app.use(
  "*",
  cors({
    origin: (origin) => {
      // Production: Only allow configured APP_ORIGIN
      if (env.NODE_ENV === "production") {
        return env.APP_ORIGIN;
      }

      // Development: Allow localhost, tunnels, and local IPs
      if (
        origin &&
        (origin.includes("localhost") ||
          origin.includes("127.0.0.1") ||
          origin.includes("192.168.") ||
          origin.includes("ngrok") ||
          origin.includes("cloudflare") ||
          origin.includes("trycloudflare.com") ||
          origin.includes("loca.lt"))
      ) {
        return origin;
      }

      // Fallback to configured origin
      return env.APP_ORIGIN || "http://localhost:3000";
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use("*", pinoLogger);

// Security headers
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("X-XSS-Protection", "1; mode=block");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Powered-By", "");
});

registerErrorHandler(app);

app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

app.doc("/openapi.json", {
  openapi: "3.1.0",
  info: { title: "MyBaliola API", version: "1.0.0", description: "Blockchain-based leave management system" },
  servers: [
    {
      url: env.API_BASE_URL ?? `http://localhost:${env.PORT ?? 8787}`,
    },
  ],
  tags: [
    { name: "Chain" },
    { name: "Multisig" },
    { name: "Blockchain Sync" },
    { name: "WebSocket" },
    { name: "Auth" },
    { name: "Employees" },
    { name: "Departments" },
    { name: "Wallets" },
    { name: "Attendance" },
    { name: "Requests" },
    { name: "Overtime Requests" },
    { name: "Leave Requests" },
    { name: "Approvals" },
    { name: "Admin" },
    { name: "Uploads" },
  ],
  "x-tagGroups": [
    { name: "Chain", tags: ["Chain", "Multisig", "Blockchain Sync"] },
    { name: "Real-Time", tags: ["WebSocket"] },
    { name: "Auth", tags: ["Auth"] },
    {
      name: "Core",
      tags: ["Employees", "Departments", "Wallets", "Attendance"],
    },
    {
      name: "Processes",
      tags: [
        "Requests",
        "Overtime Requests",
        "Leave Requests",
        "Approvals",
        "Uploads",
      ],
    },
    { name: "Operations", tags: ["Admin"] },
  ],
});

app.get(
  "/docs",
  Scalar({
    url: "/openapi.json",
    theme: "deepSpace",
  }),
);

app.get("/", (c) => c.text("MyBaliola API v1.0.0"));
app.get("/health", (c) => c.json({ status: "healthy", timestamp: new Date().toISOString() }));

registerAuthRoutes(app);
registerMetaRoutes(app);
registerMultisigApprovalsRoutes(app);
registerBlockchainSyncRoutes(app);
registerWebSocketRoutes(app);
registerEmployeeRoutes(app);
registerDepartmentRoutes(app);
registerWalletRoutes(app);
registerAttendanceRoutes(app);
registerRequestRoutes(app);
registerOvertimeRequestRoutes(app);
registerLeaveRequestRoutes(app);
registerApprovalRoutes(app);
registerAdminDashboardRoutes(app);
registerUploadRoutes(app);
documentsUploadRoutes(app);
documentsUpdateRoutes(app);
documentsGetDeleteRoutes(app);
registerSignerSessionRoutes(app);
signerUploadSignatureRoutes(app);
signerGetDeleteRoutes(app);
signerGetSignatureRoutes(app);

// Create HTTP server for WebSocket integration
const server = createServer((req, res) => {
  // Handle regular HTTP requests through Hono
  Promise.resolve(app.fetch(req as any)).then((response: Response) => {
    res.statusCode = response.status;
    response.headers.forEach((value: string, key: string) => {
      res.setHeader(key, value);
    });
    response.arrayBuffer().then((buffer: ArrayBuffer) => {
      res.end(Buffer.from(buffer));
    });
  });
});

// Initialize WebSocket server
websocketService.initialize(server);

// Start server
server.listen(env.PORT, () => {
  console.error(`[Server] MyBaliola API started on port ${env.PORT}`);
});

export default {
  port: env.PORT,
  fetch: app.fetch,
};
