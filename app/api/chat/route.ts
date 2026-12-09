const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const MODEL = 'qwen/qwen3.8-27b'
const TIMEOUT_MS = 60_000

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

function errorResponse(error: string, status: number, detalle?: unknown) {
  return Response.json({ error, ...(detalle ? { detalle } : {}) }, { status })
}

function isValidMessages(value: unknown): value is ChatMessage[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (m) =>
        m &&
        typeof m === 'object' &&
        ['system', 'user', 'assistant'].includes(m.role) &&
        typeof m.content === 'string',
    )
  )
}

export async function POST(request: Request) {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) {
    return errorResponse(
      'Falta la clave GROQ_API_KEY en el servidor. Configúrala en .env.local y reinicia el servidor.',
      500,
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return errorResponse('El cuerpo de la petición no es un JSON válido.', 400)
  }

  const messages = (body as { messages?: unknown } | null)?.messages
  if (!isValidMessages(messages)) {
    return errorResponse(
      'El campo "messages" es obligatorio y debe ser un arreglo no vacío de objetos { role, content }.',
      400,
    )
  }

  const inicio = performance.now()

  let groqResponse: Response
  try {
    groqResponse = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: MODEL, messages }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    const timeout = err instanceof Error && err.name === 'TimeoutError'
    return errorResponse(
      timeout
        ? 'Groq tardó demasiado en responder. Inténtalo de nuevo.'
        : 'No se pudo conectar con Groq. Revisa tu conexión de red e inténtalo de nuevo.',
      timeout ? 504 : 502,
    )
  }

  const data = await groqResponse.json().catch(() => null)

  if (!groqResponse.ok) {
    return errorResponse(
      `Groq respondió con un error (HTTP ${groqResponse.status}).`,
      groqResponse.status,
      data?.error?.message ?? data,
    )
  }

  const content = data?.choices?.[0]?.message?.content
  if (typeof content !== 'string') {
    return errorResponse('Groq devolvió una respuesta con un formato inesperado.', 502)
  }

  return Response.json({
    content,
    usage: data.usage ?? null,
    model: data.model ?? MODEL,
    responseTimeMs: Math.round(performance.now() - inicio),
  })
}
