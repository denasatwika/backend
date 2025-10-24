import { randomUUID } from 'node:crypto'

const PINATA_ENDPOINT = 'https://api.pinata.cloud/pinning/pinFileToIPFS'

type UploadPayload = {
  filename: string
  mimeType: string
  content: Uint8Array
}

type UploadOptions = {
  directory?: string
}

type PinataResponse = {
  cid: string
  gatewayUrl: string
  name: string
}

const assertEnv = (value: string | undefined, key: string) => {
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
  return value
}

const sanitizeFilename = (rawName: string, fallback: string) => {
  const trimmed = rawName.trim()
  if (!trimmed) return fallback

  const cleaned = trimmed.replace(/[^\w.\-]/g, '_')
  return cleaned.length > 0 ? cleaned : fallback
}

const normalizeGatewayBase = (raw?: string | null): string => {
  const fallback = 'https://gateway.pinata.cloud/ipfs'
  if (!raw || !raw.trim()) {
    return fallback
  }

  const trimmed = raw.trim().replace(/\/+$/, '')
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`

  let url: URL
  try {
    url = new URL(withProtocol)
  } catch (error) {
    throw new Error(`Invalid PINATA_GATEWAY_URL: ${raw}`)
  }

  url.search = ''
  url.hash = ''

  const segments = url.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length === 0 || segments[segments.length - 1].toLowerCase() !== 'ipfs') {
    segments.push('ipfs')
  }

  url.pathname = `/${segments.join('/')}`
  return url.toString().replace(/\/+$/, '')
}

export async function uploadToPinata(payload: UploadPayload, opts: UploadOptions = {}): Promise<PinataResponse> {
  const jwt = process.env.PINATA_JWT
  const apiKey = process.env.PINATA_API_KEY
  const apiSecret = process.env.PINATA_API_SECRET
  const gatewayBase = normalizeGatewayBase(Bun.env.PINATA_GATEWAY_URL)

  if (!jwt && !(apiKey && apiSecret)) {
    throw new Error('Configure PINATA_JWT or PINATA_API_KEY + PINATA_API_SECRET for uploads.')
  }

  const uploadId = randomUUID()
  const baseName = payload.filename || `attachment-${uploadId}`
  const sanitizedName = sanitizeFilename(baseName, `attachment-${uploadId}`)
  const directory = opts.directory ?? 'attachments'

  const normalizedContent =
    payload.content.byteOffset === 0 && payload.content.byteLength === payload.content.buffer.byteLength
      ? payload.content
      : payload.content.slice()

  const arrayBuffer = (normalizedContent.buffer as ArrayBuffer).slice(
    normalizedContent.byteOffset,
    normalizedContent.byteOffset + normalizedContent.byteLength,
  )

  const blob = new Blob([arrayBuffer], { type: payload.mimeType })

  const formData = new FormData()
  formData.append('file', blob, sanitizedName)
  formData.append(
    'pinataMetadata',
    JSON.stringify({
      name: `${directory}/${sanitizedName}`,
      keyvalues: {
        uploadId,
      },
    }),
  )

  const response = await fetch(PINATA_ENDPOINT, {
    method: 'POST',
    headers: jwt
      ? { Authorization: `Bearer ${jwt}` }
      : {
          pinata_api_key: assertEnv(apiKey, 'PINATA_API_KEY'),
          pinata_secret_api_key: assertEnv(apiSecret, 'PINATA_API_SECRET'),
        },
    body: formData,
  })

  if (!response.ok) {
    const message = await response.text().catch(() => response.statusText)
    throw new Error(`Pinata upload failed (${response.status}): ${message}`)
  }

  const result = await response.json()
  const cid: string = result.IpfsHash
  return {
    cid,
    gatewayUrl: `${gatewayBase}/${cid}`,
    name: sanitizedName,
  }
}
