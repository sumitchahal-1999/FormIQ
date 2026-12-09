
const API = 'http://localhost:8000'

async function readError(response, fallback) {
  try {
    const error = await response.json()
    if (typeof error.detail === 'string') return error.detail
    if (Array.isArray(error.detail)) {
      return error.detail.map(item => item.msg).filter(Boolean).join('; ')
    }
  } catch {}
  return fallback
}

export async function uploadPdf(file) {
  const body = new FormData()
  body.append('file', file)

  const response = await fetch(`${API}/api/upload`, {
    method: 'POST',
    body
  })

  if (!response.ok) {
    throw new Error(await readError(response, 'Upload failed'))
  }

  return response.json()
}

export async function saveTemplate(payload) {
  const response = await fetch(`${API}/api/templates/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })

  if (!response.ok) {
    throw new Error(await readError(response, 'Could not save template'))
  }

  return response.json()
}
