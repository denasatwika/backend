import { encodeFunctionData, parseAbi } from 'viem'

// LeaveCore contract ABI - manages leave request lifecycle
const leaveCoreAbi = parseAbi([
  'function createRequest(bytes32 requestId, bytes32 docHash, uint8 leaveType, uint32 leaveDays)',
  'function markPartiallyApproved(bytes32 requestId)',
  'function markApproved(bytes32 requestId)',
  'function execute(bytes32 requestId)',
  'function reject(bytes32 requestId, string reason)',
])

// CompanyMultisig contract ABI - collects approvals with role-based thresholds
const companyMultisigAbi = parseAbi([
  'function collectApproval(bytes32 requestId, address signer, uint8 role)',
  'function initializeRequest(bytes32 requestId, uint32 threshold)',
])

// LeaveType enum mapping (matches Solidity enum)
export enum LeaveType {
  NONE = 0,
  CUTI = 1,
  SAKIT = 2,
  IZIN = 3,
}

// Helper to convert string leave type to enum number
export function leaveTypeToNumber(leaveType: string): 1 | 2 | 3 {
  const normalized = leaveType.toLowerCase()
  switch (normalized) {
    case 'cuti':
      return LeaveType.CUTI
    case 'sakit':
      return LeaveType.SAKIT
    case 'izin':
      return LeaveType.IZIN
    default:
      throw new Error(`Invalid leave type: ${leaveType}`)
  }
}

// Create a new leave request on LeaveCore
export const encodeCreateRequest = (params: {
  requestId: `0x${string}`
  docHash: `0x${string}`
  leaveType: 1 | 2 | 3
  leaveDays: number
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'createRequest',
    args: [params.requestId, params.docHash, params.leaveType, params.leaveDays],
  })
}

// Mark request as partially approved (1-2 approvals)
export const encodeMarkPartiallyApproved = (params: {
  requestId: `0x${string}`
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'markPartiallyApproved',
    args: [params.requestId],
  })
}

// Mark request as approved (threshold reached)
export const encodeMarkApproved = (params: {
  requestId: `0x${string}`
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'markApproved',
    args: [params.requestId],
  })
}

// Execute the approved leave request
export const encodeExecuteRequest = (params: {
  requestId: `0x${string}`
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'execute',
    args: [params.requestId],
  })
}

// Reject a leave request
export const encodeRejectRequest = (params: {
  requestId: `0x${string}`
  reason: string
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'reject',
    args: [params.requestId, params.reason],
  })
}

// Submit an approval to CompanyMultisig
export const encodeCollectApproval = (params: {
  requestId: `0x${string}`
  signer: `0x${string}`
  role: number
}) => {
  return encodeFunctionData({
    abi: companyMultisigAbi,
    functionName: 'collectApproval',
    args: [params.requestId, params.signer, params.role],
  })
}

// Initialize request threshold on CompanyMultisig
export const encodeInitializeRequest = (params: {
  requestId: `0x${string}`
  threshold: number
}) => {
  return encodeFunctionData({
    abi: companyMultisigAbi,
    functionName: 'initializeRequest',
    args: [params.requestId, params.threshold],
  })
}

// DEPRECATED: Old SimpleLeaveBook function - kept for reference only
// export const encodeLeaveCreateRequest = (params: {...}) => { ... }
