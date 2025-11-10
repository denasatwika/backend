import { encodeFunctionData, parseAbi } from 'viem'

const leaveCoreAbi = parseAbi([
  'function createRequest(bytes32 requestId, bytes32 docHash)',
])

const companyMultisigAbi = parseAbi([
  'function collectApproval(bytes32 requestId, address signer, uint8 role)',
])

export const encodeLeaveCreateRequest = (params: {
  requestId: `0x${string}`
  docHash: `0x${string}`
}) => {
  return encodeFunctionData({
    abi: leaveCoreAbi,
    functionName: 'createRequest',
    args: [params.requestId, params.docHash],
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
