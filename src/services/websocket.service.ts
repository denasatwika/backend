import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { Hex } from "viem";

/**
 * WebSocket message types for real-time updates
 */
export type WSMessageType =
  | "APPROVAL_COLLECTED"
  | "REQUEST_APPROVED"
  | "REQUEST_EXECUTED"
  | "REQUEST_REJECTED"
  | "TOKENS_REFUNDED"
  | "APPROVAL_COUNT_UPDATE";

export interface WSMessage {
  type: WSMessageType;
  payload: any;
  timestamp: number;
}

/**
 * Client message types for WebSocket communication
 */
export type ClientMessageType = "SUBSCRIBE" | "UNSUBSCRIBE" | "AUTHENTICATE";

export interface ClientMessage {
  type: ClientMessageType;
  requestId?: string;
  userId?: string;
  walletAddress?: string;
}

export interface WSClient {
  ws: WebSocket;
  userId?: string;
  walletAddress?: string;
  subscribedRequests: Set<string>; // Request IDs this client is interested in
}

/**
 * WebSocket Service for real-time blockchain event notifications
 */
export class WebSocketService {
  private wss: WebSocketServer | null = null;
  private clients: Map<WebSocket, WSClient> = new Map();

  /**
   * Initialize WebSocket server
   */
  initialize(server: Server) {
    this.wss = new WebSocketServer({ server });

    this.wss.on("connection", (ws: WebSocket) => {
      console.log("[WebSocket] New client connected");

      // Create client record
      const client: WSClient = {
        ws,
        subscribedRequests: new Set(),
      };
      this.clients.set(ws, client);

      // Send welcome message
      this.sendToClient(ws, {
        type: "APPROVAL_COUNT_UPDATE",
        payload: { message: "Connected to MyBaliola WebSocket server" },
        timestamp: Date.now(),
      });

      // Handle incoming messages
      ws.on("message", (data: Buffer) => {
        try {
          const message = JSON.parse(data.toString());
          this.handleClientMessage(ws, message);
        } catch (error) {
          console.error("[WebSocket] Error parsing message:", error);
        }
      });

      // Handle client disconnect
      ws.on("close", () => {
        console.log("[WebSocket] Client disconnected");
        this.clients.delete(ws);
      });

      // Handle errors
      ws.on("error", (error) => {
        console.error("[WebSocket] Client error:", error);
        this.clients.delete(ws);
      });
    });

    console.log("[WebSocket] Server initialized");
  }

  /**
   * Handle messages from clients
   */
  private handleClientMessage(ws: WebSocket, message: unknown) {
    const client = this.clients.get(ws);
    if (!client) return;

    // Type guard to ensure message has required structure
    if (!this.isClientMessage(message)) {
      console.error("[WebSocket] Invalid message format:", message);
      return;
    }

    switch (message.type) {
      case "SUBSCRIBE":
        // Subscribe to specific request updates
        if (message.requestId) {
          client.subscribedRequests.add(message.requestId);
          console.log(
            `[WebSocket] Client subscribed to request ${message.requestId}`,
          );
        }
        break;

      case "UNSUBSCRIBE":
        // Unsubscribe from request updates
        if (message.requestId) {
          client.subscribedRequests.delete(message.requestId);
          console.log(
            `[WebSocket] Client unsubscribed from request ${message.requestId}`,
          );
        }
        break;

      case "AUTHENTICATE":
        // Optional: authenticate user
        client.userId = message.userId;
        client.walletAddress = message.walletAddress;
        console.log(
          `[WebSocket] Client authenticated: ${message.walletAddress}`,
        );
        break;

      default:
        console.log(`[WebSocket] Unknown message type: ${message.type}`);
    }
  }

  /**
   * Type guard to validate client messages
   */
  private isClientMessage(message: unknown): message is ClientMessage {
    return (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      typeof message.type === "string" &&
      ["SUBSCRIBE", "UNSUBSCRIBE", "AUTHENTICATE"].includes(message.type)
    );
  }

  /**
   * Send message to a specific client
   */
  private sendToClient(ws: WebSocket, message: WSMessage) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Send message to a specific user by userId
   */
  public sendMessage(userId: string, message: any) {
    console.log(`[WS Debug] Attempting to send to ${userId}. Total clients: ${this.clients.size}`);
    let sent = false;
    this.clients.forEach((client) => {
      console.log(`[WS Debug] Connected Client UID: ${client.userId}, State: ${client.ws.readyState}`);
      if (client.userId === userId) {
        this.sendToClient(client.ws, {
          type: message.type || "APPROVAL_COUNT_UPDATE",
          payload: message.payload || message,
          timestamp: Date.now(),
        });
        sent = true;
      }
    });

    if (sent) {
      console.log(`[WebSocket] Message sent to user ${userId}`);
    } else {
      console.log(`[WebSocket] User ${userId} not found or not connected`);
    }
  }

  /**
   * Broadcast message to all connected clients
   */
  broadcast(message: WSMessage) {
    this.clients.forEach((client) => {
      this.sendToClient(client.ws, message);
    });
    console.log(
      `[WebSocket] Broadcasted ${message.type} to ${this.clients.size} clients`,
    );
  }

  /**
   * Send message to clients subscribed to a specific request
   */
  broadcastToRequest(requestId: string | Hex, message: WSMessage) {
    let count = 0;
    this.clients.forEach((client) => {
      if (client.subscribedRequests.has(requestId as string)) {
        this.sendToClient(client.ws, message);
        count++;
      }
    });
    console.log(
      `[WebSocket] Sent ${message.type} to ${count} subscribed clients for request ${requestId}`,
    );
  }

  /**
   * Notify approval count update
   */
  notifyApprovalCountUpdate(
    requestId: Hex,
    approvalCount: number,
    threshold: number,
  ) {
    this.broadcastToRequest(requestId, {
      type: "APPROVAL_COUNT_UPDATE",
      payload: {
        requestId,
        approvalCount,
        threshold,
        percentage: Math.round((approvalCount / threshold) * 100),
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Notify approval collected
   */
  notifyApprovalCollected(requestId: Hex, signer: string, role: number) {
    this.broadcastToRequest(requestId, {
      type: "APPROVAL_COLLECTED",
      payload: {
        requestId,
        signer,
        role,
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Notify request approved (threshold reached)
   */
  notifyRequestApproved(requestId: Hex) {
    this.broadcastToRequest(requestId, {
      type: "REQUEST_APPROVED",
      payload: {
        requestId,
        status: "APPROVED",
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Notify request executed
   */
  notifyRequestExecuted(requestId: Hex) {
    this.broadcastToRequest(requestId, {
      type: "REQUEST_EXECUTED",
      payload: {
        requestId,
        status: "EXECUTED",
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Notify request rejected
   */
  notifyRequestRejected(requestId: Hex, reason: string) {
    this.broadcastToRequest(requestId, {
      type: "REQUEST_REJECTED",
      payload: {
        requestId,
        status: "REJECTED",
        reason,
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Notify tokens refunded
   */
  notifyTokensRefunded(requestId: Hex, requester: string, amount: number) {
    this.broadcastToRequest(requestId, {
      type: "TOKENS_REFUNDED",
      payload: {
        requestId,
        requester,
        amount,
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Get connection stats
   */
  getStats() {
    return {
      totalClients: this.clients.size,
      authenticatedClients: Array.from(this.clients.values()).filter(
        (c) => c.userId,
      ).length,
    };
  }

  /**
   * Close all connections and shutdown server
   */
  shutdown() {
    this.clients.forEach((client) => {
      client.ws.close();
    });
    this.clients.clear();

    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }

    console.log("[WebSocket] Server shutdown complete");
  }
}

// Singleton instance
export const websocketService = new WebSocketService();
