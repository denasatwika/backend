import { randomUUID } from 'node:crypto'

const PINATA_ENDPOINT = 'https://api.pinata.cloud/pinning/pinFileToIPFS'

type UploadOptions = {
  directory?: string
}

type PinataResponse = {
  cid: string
  gatewayUrl: string
}

const assertEnv = (value: string | undefined, key: string) => {
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
  return value
}

export async function uploadToPinata(file: File, opts: UploadOptions = {}): Promise<PinataResponse> {
  const jwt = Bun.env.PINATA_JWT
  const apiKey = Bun.env.PINATA_API_KEY
  const apiSecret = Bun.env.PINATA_API_SECRET
  const gatewayBase = Bun.env.PINATA_GATEWAY_URL ?? 'https://gateway.pinata.cloud/ipfs'

  if (!jwt && !(apiKey && apiSecret)) {
    throw new Error('Configure PINATA_JWT or PINATA_API_KEY + PINATA_API_SECRET for uploads.')
  }

  const uploadId = randomUUID()
  const sanitizedName = file.name || `attachment-${uploadId}`
  const directory = opts.directory ?? 'attachments'

  const formData = new FormData()
  formData.append('file', file, sanitizedName)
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
  }
}
