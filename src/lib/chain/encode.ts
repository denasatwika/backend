import { encodeFunctionData, parseAbi } from 'viem'

// LeaveCore contract ABI - manages leave request lifecycle
const leaveCoreAbi = parseAbi([
  'function createRequest(bytes32 requestId, bytes32 docHash)',
  'function markPartiallyApproved(bytes32 requestId)',
  'function markApproved(bytes32 requestId)',
  'function execute(bytes32 requestId)',
  'function reject(bytes32 requestId, string reason)',
])

// CompanyMultisig contract ABI - collects approvals with role-based thresholds
const companyMultisigAbi = parseAbi([
  'function collectApproval(bytes32 requestId, address signer, uint8 role)',
])

// Create a new leave request on LeaveCore
export const encodeCreateRequest = (params: {
  requestId: `0x${string}`
  docHash: `0x${string}`
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'createRequest',
    args: [params.requestId, params.docHash],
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

// DEPRECATED: Old SimpleLeaveBook function - kept for reference only
// export const encodeLeaveCreateRequest = (params: {...}) => { ... }
