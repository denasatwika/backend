import { and, eq, type SQL } from "drizzle-orm";
import { db, type DB } from "../db/db";
import { leaveRequests, requestStatusEnum, leaveTypeEnum } from "../db/schema";
import { type Executor } from "../lib/requester";

export type LeaveRequestExecutor = Executor;

export type LeaveRequestFilters = {
  status?: (typeof requestStatusEnum.enumValues)[number];
  leaveType?: (typeof leaveTypeEnum.enumValues)[number];
  requesterId?: string;
};

export type LeaveRequestCreateInput = {
  id: string;
  requesterId: string;
  status: (typeof requestStatusEnum.enumValues)[number];
  leaveType: (typeof leaveTypeEnum.enumValues)[number];
  leaveStartDate: string;
  leaveEndDate: string;
  leaveDays: number;
  leaveReason: string;
  notes: string | null;
};

export class LeaveRequestRepository {
  constructor(private readonly executor: DB = db) {}

  private resolve(executor?: LeaveRequestExecutor): LeaveRequestExecutor {
    return executor ?? this.executor;
  }

  async findMany(
    filters: LeaveRequestFilters = {},
    executor?: LeaveRequestExecutor,
  ) {
    const ctx = this.resolve(executor);
    const conditions: SQL<unknown>[] = [];
    if (filters.status)
      conditions.push(eq(leaveRequests.status, filters.status));
    if (filters.leaveType)
      conditions.push(eq(leaveRequests.leaveType, filters.leaveType));
    if (filters.requesterId)
      conditions.push(eq(leaveRequests.requesterId, filters.requesterId));

    if (conditions.length === 0) {
      return ctx.select().from(leaveRequests);
    }
    if (conditions.length === 1) {
      return ctx.select().from(leaveRequests).where(conditions[0]);
    }
    return ctx
      .select()
      .from(leaveRequests)
      .where(and(...conditions));
  }

  async findById(id: string, executor?: LeaveRequestExecutor) {
    const ctx = this.resolve(executor);
    const [row] = await ctx
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.id, id));
    return row ?? null;
  }

  async findByRequesterId(
    requesterId: string,
    executor?: LeaveRequestExecutor,
  ) {
    const ctx = this.resolve(executor);
    const [row] = await ctx
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.requesterId, requesterId));
    return row ?? null;
  }

  async insert(data: LeaveRequestCreateInput, executor?: LeaveRequestExecutor) {
    const ctx = this.resolve(executor);
    const [row] = await ctx.insert(leaveRequests).values(data).returning();
    return row;
  }
}
