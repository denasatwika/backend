import { and, asc, eq, inArray, isNull, lte, or } from 'drizzle-orm'
import type { Address, Hash, Hex } from 'viem'

import { db, type DB } from '../db/db'
import { leaveChainRequests } from '../db/schema'
import { LeaveBookClient, type LeaveRecordedEvent } from '../lib/leavebook-client'

const RELAY_INTERVAL_MS = 1_000
const CONFIRM_INTERVAL_MS = 5_000
const MAX_ATTEMPTS = 5
const BACKOFF_BASE_MS = 5_000
const BACKOFF_CAP_MS = 60_000

type WorkerDeps = {
  db?: DB
  client?: LeaveBookClient
}

export class LeaveChainRelayerWorker {
  private readonly db: DB
  private readonly client: LeaveBookClient
  private sendTimer?: ReturnType<typeof setInterval>
  private confirmTimer?: ReturnType<typeof setInterval>
  private sending = false
  private confirming = false

  constructor({ db: database, client }: WorkerDeps = {}) {
    this.db = database ?? db
    this.client = client ?? new LeaveBookClient()
  }

  start() {
    if (!this.sendTimer) {
      this.sendTimer = setInterval(() => {
        void this.tickSend()
      }, RELAY_INTERVAL_MS)
    }
    if (!this.confirmTimer) {
      this.confirmTimer = setInterval(() => {
        void this.tickConfirm()
      }, CONFIRM_INTERVAL_MS)
    }
  }

  stop() {
    if (this.sendTimer) {
      clearInterval(this.sendTimer)
      this.sendTimer = undefined
    }
    if (this.confirmTimer) {
      clearInterval(this.confirmTimer)
      this.confirmTimer = undefined
    }
  }

  private async tickSend() {
    if (this.sending) return
    this.sending = true
    try {
      await this.processNextQueued()
    } catch (error) {
      console.error('[leavebook:relayer] send tick failed', error)
    } finally {
      this.sending = false
    }
  }

  private async tickConfirm() {
    if (this.confirming) return
    this.confirming = true
    try {
      await this.checkAwaitingConfirmations()
    } catch (error) {
      console.error('[leavebook:relayer] confirm tick failed', error)
    } finally {
      this.confirming = false
    }
  }

  async runSendNow() {
    await this.processNextQueued()
  }

  async runConfirmNow() {
    await this.checkAwaitingConfirmations()
  }

  private async processNextQueued() {
    const job = await this.findNext(['QUEUED'])
    if (!job) return

    const alreadyProcessed = await this.client.processed(job.requestId as Hex)
    if (alreadyProcessed) {
      await this.markConfirmed(job.id, job.txHash as Hash | null)
      return
    }

    const attempts = job.attempts + 1
    const locked = await this.db
      .update(leaveChainRequests)
      .set({
        status: 'SENDING',
        sentAt: new Date(),
        attempts,
        updatedAt: new Date(),
      })
      .where(and(eq(leaveChainRequests.id, job.id), eq(leaveChainRequests.status, 'QUEUED')))
      .returning()

    if (locked.length === 0) {
      return
    }

    try {
      const txHash = await this.client.logLeave({
        requestId: job.requestId as Hex,
        requester: job.requesterAddress as Address,
        leaveType: job.leaveType as string,
        startDate: Number(job.startDate ?? 0),
        endDate: Number(job.endDate ?? 0),
        leaveDays: Number(job.leaveDays ?? 0),
        reason: job.reason as string,
      })
      await this.db
        .update(leaveChainRequests)
        .set({
          status: 'WAITING_CONFIRMATION',
          txHash,
          attempts,
          lastError: null,
          nextRunAt: new Date(Date.now() + CONFIRM_INTERVAL_MS),
          updatedAt: new Date(),
        })
        .where(eq(leaveChainRequests.id, job.id))
    } catch (error) {
      const finalFailure = attempts >= MAX_ATTEMPTS
      await this.db
        .update(leaveChainRequests)
        .set({
          status: finalFailure ? 'FAILED' : 'QUEUED',
          lastError: error instanceof Error ? error.message : 'Unknown relayer error',
          attempts,
          nextRunAt: finalFailure ? null : new Date(Date.now() + this.backoffDelay(attempts)),
          updatedAt: new Date(),
        })
        .where(eq(leaveChainRequests.id, job.id))
    }
  }

  private async checkAwaitingConfirmations() {
    const jobs = await this.findMany(['WAITING_CONFIRMATION'])
    if (jobs.length === 0) return

    for (const job of jobs) {
      const processed = await this.client.processed(job.requestId as Hex)
      if (processed) {
        await this.markConfirmed(job.id, job.txHash as Hash | null)
        continue
      }

      if (job.txHash) {
        const receipt = await this.client.getReceipt(job.txHash as Hash)
        if (receipt?.status === 'reverted') {
          await this.db
            .update(leaveChainRequests)
            .set({
              status: 'FAILED',
              lastError: 'Transaction reverted on-chain',
              nextRunAt: null,
              updatedAt: new Date(),
            })
            .where(eq(leaveChainRequests.id, job.id))
          continue
        }
      }

      await this.db
        .update(leaveChainRequests)
        .set({
          nextRunAt: new Date(Date.now() + CONFIRM_INTERVAL_MS),
        })
        .where(eq(leaveChainRequests.id, job.id))
    }
  }

  private async markConfirmed(id: string, txHash: Hash | null) {
    await this.db
      .update(leaveChainRequests)
      .set({
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        txHash: txHash ?? null,
        lastError: null,
        nextRunAt: null,
        updatedAt: new Date(),
      })
      .where(eq(leaveChainRequests.id, id))
  }

  private async findNext(statuses: ('QUEUED' | 'WAITING_CONFIRMATION')[]) {
    const now = new Date()
    const rows = await this.db
      .select()
      .from(leaveChainRequests)
      .where(
        and(
          inArray(leaveChainRequests.status, statuses),
          or(isNull(leaveChainRequests.nextRunAt), lte(leaveChainRequests.nextRunAt, now)),
        ),
      )
      .orderBy(asc(leaveChainRequests.updatedAt))
      .limit(1)
    return rows[0]
  }

  private async findMany(statuses: ('WAITING_CONFIRMATION')[]) {
    const now = new Date()
    return this.db
      .select()
      .from(leaveChainRequests)
      .where(
        and(
          inArray(leaveChainRequests.status, statuses),
          or(isNull(leaveChainRequests.nextRunAt), lte(leaveChainRequests.nextRunAt, now)),
        ),
      )
      .limit(10)
  }

  private backoffDelay(attempts: number) {
    const delay = BACKOFF_BASE_MS * Math.pow(2, attempts - 1)
    return Math.min(delay, BACKOFF_CAP_MS)
  }
}

export class LeaveChainEventWatcher {
  private readonly db: DB
  private readonly client: LeaveBookClient
  private unsubscribe?: () => void

  constructor({ db: database, client }: WorkerDeps = {}) {
    this.db = database ?? db
    this.client = client ?? new LeaveBookClient()
  }

  start() {
    if (this.unsubscribe) {
      return
    }
    this.unsubscribe = this.client.watchLeaveRecorded((log) => {
      void this.onLog(log)
    })
  }

  stop() {
    if (this.unsubscribe) {
      this.unsubscribe()
      this.unsubscribe = undefined
    }
  }

  private async onLog(log: LeaveRecordedEvent) {
    await this.db
      .update(leaveChainRequests)
      .set({
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        txHash: log.transactionHash,
        lastError: null,
        nextRunAt: null,
        updatedAt: new Date(),
      })
      .where(eq(leaveChainRequests.requestId, log.requestId))
  }
}

export const startLeaveChainWorkers = () => {
  const client = new LeaveBookClient()
  const relayer = new LeaveChainRelayerWorker({ db, client })
  const watcher = new LeaveChainEventWatcher({ db, client })
  relayer.start()
  watcher.start()
  return () => {
    relayer.stop()
    watcher.stop()
  }
}
