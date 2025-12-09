import { randomUUID } from "node:crypto";

import type { InferSelectModel } from "drizzle-orm";
import { and, eq } from "drizzle-orm";
import { createPublicClient, http, getAddress, type Address } from "viem";

import { db, type DB } from "../db/db";
import {
  approvals,
  employeeLevelEnum,
  leaveRequests,
  leaveTypeEnum,
  requestStatusEnum,
  wallets,
} from "../db/schema";
import { getChainConfig } from "../config/chain";
import {
  ApprovalError,
  planApprovals,
  materializeLeaveApprovals,
  approveLeave,
  rejectLeave,
  presentApprovalStatus,
} from "../lib/approval";
import {
  approvalKey,
  collectRequesterMeta,
  fetchLeaveRequester,
  type RequesterMeta,
  type Executor,
} from "../lib/requester";
import {
  fetchAttachmentsForRequests,
  linkAttachments,
  mapAttachmentRow,
  type RequestAttachmentRow,
} from "../lib/attachment-utils";
import {
  LeaveRequestRepository,
  type LeaveRequestFilters,
  type LeaveRequestCreateInput,
} from "../repositories/leave-request.repository";

type LeaveRow = InferSelectModel<typeof leaveRequests>;
type LeaveApprovalRow = InferSelectModel<typeof approvals>;

export type LeaveApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "BLOCKED";

export type LeaveApprovalView = {
  id: string;
  leaveRequestId: string;
  approverId: string;
  approverLevel: (typeof employeeLevelEnum.enumValues)[number];
  stage: number;
  status: LeaveApprovalStatus;
  comments: string | null;
  commentsHash: string | null;
  signature: string | null;
  signatureR: string | null;
  signatureS: string | null;
  signatureV: number | null;
  signedAt: string | null;
  decidedAt: string | null;
  blockchainTxHash: string | null;
  requesterId: string | null;
  requesterName: string | null;
  requesterDepartment: string | null;
};

export type LeaveRequestView = {
  id: string;
  requesterId: string;
  requesterName: string | null;
  requesterDepartment: string | null;
  requesterWalletAddress: string | null;
  onChainRequestId: string | null;
  type: "LEAVE";
  status: (typeof requestStatusEnum.enumValues)[number];
  leaveType: (typeof leaveTypeEnum.enumValues)[number];
  leaveStartDate: string;
  leaveEndDate: string;
  leaveDays: number;
  leaveReason: string;
  notes: string | null;
  attachments: ReturnType<typeof mapAttachmentRow>[];
  createdAt: string | null;
  updatedAt: string | null;
  approvals: LeaveApprovalView[];
};

export type LeaveRequestDecisionResult = {
  id: string;
  status: (typeof requestStatusEnum.enumValues)[number];
  approvals: LeaveApprovalView[];
};

export type LeaveRequestCreatePayload = {
  requesterId: string;
  leaveType: (typeof leaveTypeEnum.enumValues)[number];
  leaveStartDate: string;
  leaveEndDate: string;
  leaveDays: number;
  leaveReason: string;
  notes?: string;
  attachmentIds?: readonly (string | { id?: string | null })[];
};

export class LeaveRequestService {
  private readonly repository: LeaveRequestRepository;
  private readonly db: DB;

  constructor(opts: { repository?: LeaveRequestRepository; db?: DB } = {}) {
    this.db = opts.db ?? db;
    this.repository = opts.repository ?? new LeaveRequestRepository(this.db);
  }

  async list(filters: LeaveRequestFilters = {}): Promise<LeaveRequestView[]> {
    const rows = await this.repository.findMany(filters);
    if (rows.length === 0) return [];

    const requesterMeta = await collectRequesterMeta(
      this.db,
      rows.map((row) => ({ requestType: "LEAVE" as const, requestId: row.id })),
    );

    const attachmentMap = await fetchAttachmentsForRequests(
      this.db,
      "LEAVE",
      rows.map((row) => row.id),
    );

    const results = await Promise.all(
      rows.map(async (row) => {
        const attachments = attachmentMap.get(this.attachmentKey(row.id)) ?? [];
        const meta = requesterMeta.get(approvalKey("LEAVE", row.id)) ?? null;
        const approvals = await this.fetchLeaveApprovals(this.db, row.id, meta);
        return this.mapLeaveRow(row, attachments, meta, approvals);
      }),
    );

    return results;
  }

  async create(payload: LeaveRequestCreatePayload): Promise<LeaveRequestView> {
    try {
      // Validate CutiToken balance before creating request
      const wallet = await this.db.query.wallets.findFirst({
        where: eq(wallets.employeeId, payload.requesterId),
      });

      if (!wallet || !wallet.address) {
        throw new ApprovalError(400, "Requester wallet not found");
      }

      const requesterAddress = getAddress(wallet.address as Address);
      const chainConfig = getChainConfig();

      if (chainConfig.cutiTokenAddress && chainConfig.rpcUrl) {
        const publicClient = createPublicClient({
          transport: http(chainConfig.rpcUrl),
        });

        try {
          const balance = (await publicClient.readContract({
            address: chainConfig.cutiTokenAddress,
            abi: [
              {
                name: "balanceOf",
                type: "function",
                stateMutability: "view",
                inputs: [{ name: "account", type: "address" }],
                outputs: [{ name: "", type: "uint256" }],
              },
            ],
            functionName: "balanceOf",
            args: [requesterAddress],
          })) as bigint;

          const balanceNumber = Number(balance);
          if (balanceNumber < payload.leaveDays) {
            throw new ApprovalError(
              400,
              `Saldo CUTI tidak mencukupi. Anda memiliki ${balanceNumber} hari, tetapi meminta ${payload.leaveDays} hari`
            );
          }
        } catch (error) {
          // If it's already an ApprovalError, rethrow it
          if (error instanceof ApprovalError) {
            throw error;
          }
          // Log other errors but don't block (blockchain will validate anyway)
          console.error("[LeaveRequestService] Failed to check balance:", error);
        }
      }

      const result = await this.db.transaction(async (tx) => {
        const chain = await planApprovals(tx, {
          requesterId: payload.requesterId,
        });

        const row = await this.repository.insert(
          this.makeCreateInput(payload),
          tx,
        );

        await materializeLeaveApprovals(tx, row.id, chain);

        const attachments = await linkAttachments(tx, {
          requestType: "LEAVE",
          requestId: row.id,
          attachmentIds: payload.attachmentIds ?? [],
          requesterId: payload.requesterId,
        });

        const meta = await fetchLeaveRequester(tx, row.id);
        const approvals = await this.fetchLeaveApprovals(tx, row.id, meta);

        return { row, approvals, attachments, meta };
      });

      return this.mapLeaveRow(
        result.row,
        result.attachments,
        result.meta,
        result.approvals,
      );
    } catch (error) {
      if (error instanceof ApprovalError) {
        throw error;
      }
      throw new Error(
        error instanceof Error
          ? error.message
          : "Failed to create leave request",
      );
    }
  }

  async approve(
    id: string,
    actorId: string,
    comments?: string,
  ): Promise<LeaveRequestDecisionResult> {
    try {
      const { request, approvals } = await this.db.transaction(async (tx) => {
        await approveLeave(tx, id, actorId, comments);

        const request = await this.repository.findById(id, tx);
        if (!request) {
          throw new ApprovalError(404, "Leave request not found");
        }

        const meta = await fetchLeaveRequester(tx, id);
        const approvals = await this.fetchLeaveApprovals(tx, id, meta);
        return { request, approvals };
      });

      return {
        id,
        status: request.status,
        approvals,
      };
    } catch (error) {
      if (error instanceof ApprovalError) {
        throw error;
      }
      throw new Error(
        error instanceof Error
          ? error.message
          : "Failed to approve leave request",
      );
    }
  }

  async reject(
    id: string,
    actorId: string,
    comments?: string,
  ): Promise<LeaveRequestDecisionResult> {
    try {
      const { request, approvals } = await this.db.transaction(async (tx) => {
        await rejectLeave(tx, id, actorId, comments);

        const request = await this.repository.findById(id, tx);
        if (!request) {
          throw new ApprovalError(404, "Leave request not found");
        }

        const meta = await fetchLeaveRequester(tx, id);
        const approvals = await this.fetchLeaveApprovals(tx, id, meta);
        return { request, approvals };
      });

      return {
        id,
        status: request.status,
        approvals,
      };
    } catch (error) {
      if (error instanceof ApprovalError) {
        throw error;
      }
      throw new Error(
        error instanceof Error
          ? error.message
          : "Failed to reject leave request",
      );
    }
  }

  async getById(id: string): Promise<LeaveRequestView | null> {
    const row = await this.repository.findById(id);
    if (!row) return null;

    const attachmentMap = await fetchAttachmentsForRequests(this.db, "LEAVE", [
      row.id,
    ]);
    const meta = await fetchLeaveRequester(this.db, row.id);
    const approvals = await this.fetchLeaveApprovals(this.db, id, meta);

    return this.mapLeaveRow(
      row,
      attachmentMap.get(this.attachmentKey(row.id)) ?? [],
      meta,
      approvals,
    );
  }

  async getLatestByRequester(
    requesterId: string,
  ): Promise<LeaveRequestView | null> {
    const row = await this.repository.findByRequesterId(requesterId);
    if (!row) return null;

    const attachmentMap = await fetchAttachmentsForRequests(this.db, "LEAVE", [
      row.id,
    ]);
    const meta = await fetchLeaveRequester(this.db, row.id);
    const approvals = await this.fetchLeaveApprovals(this.db, row.id, meta);

    return this.mapLeaveRow(
      row,
      attachmentMap.get(this.attachmentKey(row.id)) ?? [],
      meta,
      approvals,
    );
  }

  private makeCreateInput(
    payload: LeaveRequestCreatePayload,
  ): LeaveRequestCreateInput {
    const input: LeaveRequestCreateInput = {
      id: randomUUID(),
      requesterId: payload.requesterId,
      leaveType: payload.leaveType,
      leaveStartDate: payload.leaveStartDate,
      leaveEndDate: payload.leaveEndDate,
      leaveDays: payload.leaveDays,
      leaveReason: payload.leaveReason,
      notes: payload.notes ?? null,
      status: "PENDING",
    };
    return input;
  }

  private attachmentKey(id: string) {
    return `LEAVE:${id}`;
  }

  private async fetchLeaveApprovals(
    executor: Executor,
    leaveRequestId: string,
    meta?: RequesterMeta | null,
  ): Promise<LeaveApprovalView[]> {
    const rows: LeaveApprovalRow[] = await executor
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.requestType, "LEAVE"),
          eq(approvals.requestId, leaveRequestId),
        ),
      )
      .orderBy(approvals.stage);

    const normalizedMeta =
      meta ?? (await fetchLeaveRequester(executor, leaveRequestId));
    return rows.map((row) => this.mapLeaveApproval(row, normalizedMeta));
  }

  private mapLeaveApproval(
    row: LeaveApprovalRow,
    meta?: RequesterMeta | null,
  ): LeaveApprovalView {
    return {
      id: row.id,
      leaveRequestId: row.requestId,
      approverId: row.approverId,
      approverLevel: row.approverLevel,
      stage: row.stage,
      status: this.normalizeApprovalStatus(row.status),
      comments: row.comments ?? null,
      commentsHash: row.commentsHash ?? null,
      signature: row.signature ?? null,
      signatureR: row.signatureR ?? null,
      signatureS: row.signatureS ?? null,
      signatureV: row.signatureV ?? null,
      signedAt: this.asDateTimeString(row.signedAt),
      decidedAt: this.asDateTimeString(row.decidedAt),
      blockchainTxHash: row.blockchainTxHash ?? null,
      requesterId: meta?.requesterId ?? null,
      requesterName: meta?.requesterName ?? null,
      requesterDepartment: meta?.requesterDepartment ?? null,
    };
  }

  private mapLeaveRow(
    row: LeaveRow,
    attachments: RequestAttachmentRow[] = [],
    meta?: RequesterMeta | null,
    approvals: LeaveApprovalView[] = [],
  ): LeaveRequestView {
    return {
      id: row.id,
      requesterId: row.requesterId,
      requesterName: meta?.requesterName ?? null,
      requesterDepartment: meta?.requesterDepartment ?? null,
      requesterWalletAddress: meta?.requesterWalletAddress ?? null,
      onChainRequestId: meta?.onChainRequestId ?? null,
      type: "LEAVE",
      status: row.status,
      leaveType: row.leaveType,
      leaveStartDate: this.asDateString(row.leaveStartDate)!,
      leaveEndDate: this.asDateString(row.leaveEndDate)!,
      leaveDays: row.leaveDays,
      leaveReason: row.leaveReason,
      notes: row.notes ?? null,
      attachments: attachments.map(mapAttachmentRow),
      createdAt: this.asDateTimeString(row.createdAt),
      updatedAt: this.asDateTimeString(row.updatedAt),
      approvals,
    };
  }

  private normalizeApprovalStatus(
    status: (typeof requestStatusEnum.enumValues)[number],
  ): LeaveApprovalStatus {
    return presentApprovalStatus(status) as LeaveApprovalStatus;
  }

  private asDateString(value: Date | string | null | undefined) {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return value;
  }

  private asDateTimeString(value: Date | string | null | undefined) {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    return value;
  }
}
