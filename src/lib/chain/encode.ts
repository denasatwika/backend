import { encodeFunctionData, parseAbi } from 'viem'

const leaveCoreAbi = parseAbi([
  'function recordLeave(bytes32 requestId, address requester, string leaveType, uint64 startDate, uint64 endDate, uint32 leaveDays, string reason)',
])

const companyMultisigAbi = parseAbi([
  'function collectApproval(bytes32 requestId, address signer, uint8 role)',
])

export const encodeLeaveCreateRequest = (params: {
  requestId: `0x${string}`
  requester: `0x${string}`
  leaveType: string
  startDate: number
  endDate: number
  leaveDays: number
  reason: string
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'recordLeave',
    args: [
      params.requestId,
      params.requester,
      params.leaveType,
      BigInt(params.startDate),
      BigInt(params.endDate),
      BigInt(params.leaveDays),
      params.reason,
    ],
  })
}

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
