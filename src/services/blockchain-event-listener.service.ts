import {
  createPublicClient,
  http,
  parseAbiItem,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { localhost } from "viem/chains";
import { getChainConfig } from "../config/chain";
import { db } from "../db/db";
import { leaveRequests, approvals, multisigRequestState } from "../db/schema";
import { and, eq } from "drizzle-orm";
import { blockchainReader, RequestStatus } from "./blockchain-reader.service";
import { websocketService } from "./websocket.service";

type EventHandler = (log: Log) => Promise<void>;

export class BlockchainEventListenerService {
  private client: ReturnType<typeof createPublicClient>;
  private chainConfig: ReturnType<typeof getChainConfig>;
  private isListening = false;
  private lastProcessedBlock: bigint = 0n;

  constructor() {
    this.chainConfig = getChainConfig();
    this.client = createPublicClient({
      chain: localhost,
      transport: http(this.chainConfig.rpcUrl),
    });
  }

  /**
   * Start listening to blockchain events
   */
  async start(fromBlock?: bigint) {
    if (this.isListening) {
      console.log("[BlockchainEventListener] Already listening");
      return;
    }

    this.isListening = true;
    this.lastProcessedBlock = fromBlock ?? (await this.client.getBlockNumber());

    console.log(
      `[BlockchainEventListener] Starting from block ${this.lastProcessedBlock}`,
    );

    // Poll for new blocks every 2 seconds
    this.pollForEvents();
  }

  /**
   * Stop listening
   */
  stop() {
    this.isListening = false;
    console.log("[BlockchainEventListener] Stopped");
  }

  /**
   * Poll for new events
   */
  private async pollForEvents() {
    while (this.isListening) {
      try {
        const currentBlock = await this.client.getBlockNumber();

        if (currentBlock > this.lastProcessedBlock) {
          await this.processBlockRange(
            this.lastProcessedBlock + 1n,
            currentBlock,
          );
          this.lastProcessedBlock = currentBlock;
        }

        // Wait 2 seconds before next poll
        await new Promise((resolve) => setTimeout(resolve, 2000));
      } catch (error) {
        console.error("[BlockchainEventListener] Error in poll loop:", error);
        // Continue polling even if error occurs
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  }

  /**
   * Process events in a block range
   */
  private async processBlockRange(fromBlock: bigint, toBlock: bigint) {
    console.log(
      `[BlockchainEventListener] Processing blocks ${fromBlock} to ${toBlock}`,
    );

    // Get all relevant events
    await Promise.all([
      this.processRequestCreatedEvents(fromBlock, toBlock),
      this.processRequestApprovedEvents(fromBlock, toBlock),
      this.processRequestExecutedEvents(fromBlock, toBlock),
      this.processApprovalCollectedEvents(fromBlock, toBlock),
      this.processRejectionCollectedEvents(fromBlock, toBlock),
      this.processTokensRefundedEvents(fromBlock, toBlock),
    ]);
  }

  /**
   * Handle RequestCreated events from LeaveCore
   */
  private async processRequestCreatedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.leaveCoreAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem(
          "event RequestCreated(bytes32 indexed requestId, address indexed requester, bytes32 docHash, uint256 createdAt)",
        ),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleRequestCreated(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing RequestCreated:",
        error,
      );
    }
  }

  /**
   * Handle RequestApproved events from LeaveCore
   */
  private async processRequestApprovedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.leaveCoreAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem("event RequestApproved(bytes32 indexed requestId)"),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleRequestApproved(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing RequestApproved:",
        error,
      );
    }
  }

  /**
   * Handler for RequestExecuted event
   */
  private async handleRequestExecuted(log: Log) {
    const { args, transactionHash } = log as any;
    const requestId = args.requestId as Hex;

    console.log(`[BlockchainEventListener] RequestExecuted: ${requestId}`);

    // Read current blockchain state
    const blockchainState = await blockchainReader.getLeaveRequest(requestId);
    if (!blockchainState) return;

    const statusString = blockchainReader.statusToString(
      blockchainState.status,
    );

    // Update leave request status to APPROVED (EXECUTED is tracked in blockchainStatus)
    try {
      await db
        .update(leaveRequests)
        .set({
          blockchainStatus: statusString,
          status: "APPROVED",
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.blockchainTxHash, transactionHash));

      console.log(
        `[BlockchainEventListener] Updated request status to ${statusString}`,
      );

      // Send WebSocket notification
      websocketService.notifyRequestExecuted(requestId);
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error updating executed request:",
        error,
      );
    }
  }

  /**
   * Handle RequestExecuted events from LeaveCore
   */
  private async processRequestExecutedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.leaveCoreAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem("event RequestExecuted(bytes32 indexed requestId)"),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleRequestExecuted(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing RequestExecuted:",
        error,
      );
    }
  }

  /**
   * Handle ApprovalCollected events from CompanyMultisig
   */
  private async processApprovalCollectedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.companyMultisigAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.companyMultisigAddress as Address,
        event: parseAbiItem(
          "event ApprovalCollected(bytes32 indexed requestId, address indexed signer, uint8 indexed role)",
        ),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleApprovalCollected(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing ApprovalCollected:",
        error,
      );
    }
  }

  /**
   * Handler for RequestCreated event
   */
  private async handleRequestCreated(log: Log) {
    const { args, transactionHash } = log as any;

    const requestId = args.requestId as Hex;
    const requester = args.requester as Address;

    console.log(`[BlockchainEventListener] RequestCreated: ${requestId}`);

    // Find matching leave_request by looking for the requester's wallet
    // and recent creation time
    try {
      const result = await db
        .update(leaveRequests)
        .set({
          blockchainTxHash: transactionHash,
          blockchainStatus: "CREATED",
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.blockchainTxHash, transactionHash))
        .returning();

      if (result.length > 0) {
        console.log(
          `[BlockchainEventListener] Updated leave request: ${result[0].id}`,
        );
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error updating leave request:",
        error,
      );
    }
  }

  /**
   * Handler for RequestApproved event
   */
  private async handleRequestApproved(log: Log) {
    const { args, transactionHash } = log as any;
    const requestId = args.requestId as Hex;

    console.log(`[BlockchainEventListener] RequestApproved: ${requestId}`);

    // Read current blockchain state
    const blockchainState = await blockchainReader.getLeaveRequest(requestId);
    if (!blockchainState) return;

    const statusString = blockchainReader.statusToString(
      blockchainState.status,
    );

    // Update all matching leave requests
    try {
      await db
        .update(leaveRequests)
        .set({
          blockchainStatus: statusString,
          status:
            blockchainState.status >= RequestStatus.APPROVED
              ? "APPROVED"
              : "PENDING",
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.blockchainTxHash, transactionHash));

      console.log(
        `[BlockchainEventListener] Updated request status to ${statusString}`,
      );

      // Send WebSocket notification
      websocketService.notifyRequestApproved(requestId);
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error updating request status:",
        error,
      );
    }
  }

  /**
   * Handler for ApprovalCollected event
   */
  private async handleApprovalCollected(log: Log) {
    const { args, transactionHash } = log as any;

    const requestId = args.requestId as Hex;
    const signer = args.signer as Address;
    const role = args.role;

    console.log(
      `[BlockchainEventListener] ApprovalCollected: ${requestId} by ${signer} (role ${role})`,
    );

    // Update approval record with blockchain confirmation
    try {
      // Find approval by signer wallet and request
      // This is a simplified version - in production you'd need more precise matching
      await db
        .update(approvals)
        .set({
          blockchainTxHash: transactionHash,
          blockchainConfirmedAt: new Date(),
          blockchainSynced: true,
          status: "APPROVED",
          decidedAt: new Date(),
        })
        .where(eq(approvals.blockchainTxHash, transactionHash));

      console.log(`[BlockchainEventListener] Updated approval for ${signer}`);

      // Send WebSocket notification
      websocketService.notifyApprovalCollected(requestId, signer, role);

      // Also get current approval count and notify
      try {
        const approvalState =
          await blockchainReader.getMultisigState(requestId);
        if (approvalState) {
          websocketService.notifyApprovalCountUpdate(
            requestId,
            approvalState.approvalCount,
            approvalState.threshold,
          );
        }
      } catch (err) {
        console.error(
          "[BlockchainEventListener] Error reading approval count:",
          err,
        );
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error updating approval:",
        error,
      );
    }
  }

  /**
   * Handle RejectionCollected events from CompanyMultisig
   */
  private async processRejectionCollectedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.companyMultisigAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.companyMultisigAddress as Address,
        event: parseAbiItem(
          "event RejectionCollected(bytes32 indexed requestId, address indexed rejector, uint8 role, string reason)",
        ),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleRejectionCollected(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing RejectionCollected:",
        error,
      );
    }
  }

  /**
   * Handler for RejectionCollected event
   */
  private async handleRejectionCollected(log: Log) {
    const { args, transactionHash } = log as any;

    const requestId = args.requestId as Hex;
    const rejector = args.rejector as Address;
    const roleRaw = args.role;
    const role = typeof roleRaw === "bigint" ? Number(roleRaw) : roleRaw;
    const reason = args.reason as string;

    console.log(
      `[BlockchainEventListener] RejectionCollected: ${requestId} by ${rejector} (role ${role}) - Reason: ${reason}`,
    );

    // Update leave request status to REJECTED
    try {
      // Query multisig_request_state to find leaveRequestId
      const [requestState] = await db
        .select({
          leaveRequestId: multisigRequestState.leaveRequestId,
        })
        .from(multisigRequestState)
        .where(eq(multisigRequestState.requestId, requestId))
        .limit(1);

      if (!requestState?.leaveRequestId) {
        console.warn(
          `[BlockchainEventListener] No multisig_request_state found for requestId ${requestId}`,
        );
        return;
      }

      // Read current blockchain state
      const blockchainState = await blockchainReader.getLeaveRequest(requestId);
      if (blockchainState) {
        const statusString = blockchainReader.statusToString(
          blockchainState.status,
        );

        // Update using leaveRequestId from multisig_request_state
        await db
          .update(leaveRequests)
          .set({
            blockchainStatus: statusString,
            status: "REJECTED",
            updatedAt: new Date(),
          })
          .where(eq(leaveRequests.id, requestState.leaveRequestId));

        console.log(
          `[BlockchainEventListener] Updated request ${requestState.leaveRequestId} status to REJECTED`,
        );
      }

      // Update approval record (rejection stored in approvals table with status='REJECTED')
      const roleLabel =
        role === 1
          ? "SUPERVISOR"
          : role === 2
            ? "CHIEF"
            : role === 3
              ? "HR"
              : undefined;

      if (roleLabel) {
        const updated = await db
          .update(approvals)
          .set({
            blockchainTxHash: transactionHash,
            blockchainConfirmedAt: new Date(),
            blockchainSynced: true,
            status: "REJECTED",
            decidedAt: new Date(),
          })
          .where(
            and(
              eq(approvals.requestId, requestState.leaveRequestId),
              eq(approvals.approverLevel, roleLabel),
            ),
          )
          .returning();

        if (updated.length === 0) {
          console.warn(
            `[BlockchainEventListener] No approval row updated for rejection ${requestId} (${roleLabel})`,
          );
        } else {
          console.log(
            `[BlockchainEventListener] Updated rejection for ${rejector} (role ${roleLabel})`,
          );
        }
      } else {
        console.warn(
          `[BlockchainEventListener] Unknown role value ${role} for rejection ${requestId}`,
        );
      }

      // Send WebSocket notification
      websocketService.notifyRequestRejected(requestId, reason);
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error updating rejection:",
        error,
      );
    }
  }

  /**
   * Handle TokensRefunded events from LeaveCore
   */
  private async processTokensRefundedEvents(
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    if (!this.chainConfig.leaveCoreAddress) return;

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem(
          "event TokensRefunded(bytes32 indexed requestId, address indexed requester, uint256 amount)",
        ),
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        await this.handleTokensRefunded(log);
      }
    } catch (error) {
      console.error(
        "[BlockchainEventListener] Error processing TokensRefunded:",
        error,
      );
    }
  }

  /**
   * Handler for TokensRefunded event
   */
  private async handleTokensRefunded(log: Log) {
    const { args, transactionHash } = log as any;

    const requestId = args.requestId as Hex;
    const requester = args.requester as Address;
    const amount = args.amount;

    console.log(
      `[BlockchainEventListener] TokensRefunded: ${requestId} - ${amount} tokens refunded to ${requester}`,
    );

    // The refund happens when a request is rejected, so the status should already be REJECTED
    // We just log this for tracking purposes - no database update needed since rejection already handled it
    console.log(
      `[BlockchainEventListener] Token refund processed for request ${requestId}`,
    );

    // Send WebSocket notification
    websocketService.notifyTokensRefunded(requestId, requester, Number(amount));
  }
}

// Singleton instance
export const blockchainEventListener = new BlockchainEventListenerService();
