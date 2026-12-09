'use client'

import { useEffect, useRef, useState } from 'react'

type Usage = {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  completion_time?: number // segundos (Groq lo envía a veces)
}

// 'sys' son avisos locales (errores, etc.): se muestran pero nunca se envían a la API.
// Los mensajes del asistente guardan sus métricas para que persistan con la conversación.
type Message = {
  id: string
  from: 'me' | 'bot' | 'sys'
  text: string
  time: string
  usage?: Usage
  model?: string
  responseMs?: number
  tokensPerSec?: number
}

const STORAGE_KEY = 'messenger-chat'
const CONTEXT_WINDOW = 131_072
const USD_PER_M_INPUT = 0.8
const USD_PER_M_OUTPUT = 4.0
const CHART_REPLIES = 12

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const now = () => new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })
const fmt = (n: number) => n.toLocaleString('es-CL')

function isUsage(value: unknown): value is Usage {
  const u = value as Usage | null
  return (
    !!u &&
    typeof u.prompt_tokens === 'number' &&
    typeof u.completion_tokens === 'number' &&
    typeof u.total_tokens === 'number'
  )
}

// tok/s: se prefiere el tiempo de generación que informa Groq; si no viene, el tiempo total de la petición
function tokensPerSecond(usage: Usage, responseMs: number) {
  const seconds = usage.completion_time && usage.completion_time > 0 ? usage.completion_time : responseMs / 1000
  return seconds > 0 ? usage.completion_tokens / seconds : 0
}

// Valida lo leído de localStorage (puede venir corrupto o de una versión anterior)
function isMessage(value: unknown): value is Message {
  const m = value as Message | null
  return (
    !!m &&
    typeof m.id === 'string' &&
    (m.from === 'me' || m.from === 'bot' || m.from === 'sys') &&
    typeof m.text === 'string' &&
    typeof m.time === 'string' &&
    (m.usage === undefined || isUsage(m.usage))
  )
}

// Traduce el status HTTP de /api/chat a un mensaje claro para el usuario
function errorMessage(status: number, routeError?: string) {
  switch (status) {
    case 401:
      return 'La clave de Groq es inválida o no está configurada. Revisa GROQ_API_KEY en .env.local y reinicia el servidor.'
    case 404:
      return 'El modelo no está disponible en Groq en este momento.'
    case 429:
      return 'Se alcanzó el límite del plan gratuito de Groq. Espera unos segundos e inténtalo de nuevo.'
    default:
      return routeError || `Algo salió mal (código ${status}).`
  }
}

export default function Page() {
  // useState: mensajes (cada respuesta lleva sus métricas), valor del campo de texto y estado de carga
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  // Evita que el guardado pise lo almacenado antes de haberlo cargado
  const [hydrated, setHydrated] = useState(false)

  const historyRef = useRef<HTMLDivElement>(null)

  // Al montar: restaurar la conversación (con su usage) desde localStorage.
  // Se hace en un efecto y no en el render inicial para no provocar errores de hidratación.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed: unknown = JSON.parse(saved)
        if (Array.isArray(parsed)) setMessages(parsed.filter(isMessage))
      }
    } catch {
      // Datos corruptos o localStorage no disponible: empezamos con una conversación vacía
    }
    setHydrated(true)
  }, [])

  // Tras cada cambio (una vez cargado): guardar la conversación
  useEffect(() => {
    if (!hydrated) return
    try {
      if (messages.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(messages))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Cuota llena o localStorage no disponible: la conversación sigue funcionando en memoria
    }
  }, [messages, hydrated])

  // Mantiene el historial desplazado hasta el último mensaje
  useEffect(() => {
    historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight })
  }, [messages, loading])

  function addSys(text: string) {
    setMessages((prev) => [...prev, { id: uid(), from: 'sys', text: `⚠ ${text}`, time: now() }])
  }

  async function send() {
    const text = input.trim()
    if (!text || loading) return

    const next: Message[] = [...messages, { id: uid(), from: 'me', text, time: now() }]
    setMessages(next)
    setInput('')
    setLoading(true)

    // Historial completo (la API es stateless), sin las líneas 'sys'
    const apiMessages = next
      .filter((m) => m.from !== 'sys')
      .map((m) => ({ role: m.from === 'me' ? 'user' : 'assistant', content: m.text }))

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      })
      const data = await res.json().catch(() => null)

      if (!res.ok) {
        addSys(errorMessage(res.status, data?.error))
        return
      }
      if (typeof data?.content !== 'string' || !data.content.trim()) {
        addSys('El asistente no devolvió ninguna respuesta. Inténtalo de nuevo.')
        return
      }

      // Solo guardamos los campos que usamos (Groq añade queue_time, prompt_time, etc.)
      const usage: Usage | undefined = isUsage(data.usage)
        ? {
            prompt_tokens: data.usage.prompt_tokens,
            completion_tokens: data.usage.completion_tokens,
            total_tokens: data.usage.total_tokens,
            completion_time: typeof data.usage.completion_time === 'number' ? data.usage.completion_time : undefined,
          }
        : undefined
      const responseMs = typeof data.responseTimeMs === 'number' ? data.responseTimeMs : undefined
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          from: 'bot',
          text: data.content,
          time: now(),
          usage,
          model: typeof data.model === 'string' ? data.model : undefined,
          responseMs,
          tokensPerSec: usage && responseMs !== undefined ? tokensPerSecond(usage, responseMs) : undefined,
        },
      ])
    } catch {
      addSys('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setLoading(false)
    }
  }

  function clearConversation() {
    setMessages([])
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // localStorage no disponible (modo privado, etc.): no hay nada que limpiar
    }
  }

  const chatMessages = messages.filter((m) => m.from !== 'sys')
  const lastChat = chatMessages[chatMessages.length - 1]

  // Métricas derivadas de los mensajes en estado: así siempre cuadran con el historial
  // y se reconstruyen idénticas al restaurar la conversación.
  const replies = messages.filter((m): m is Message & { usage: Usage } => m.from === 'bot' && !!m.usage)
  const promptTotal = replies.reduce((sum, m) => sum + m.usage.prompt_tokens, 0)
  const completionTotal = replies.reduce((sum, m) => sum + m.usage.completion_tokens, 0)
  const grandTotal = promptTotal + completionTotal
  const cost = (promptTotal * USD_PER_M_INPUT + completionTotal * USD_PER_M_OUTPUT) / 1_000_000

  const lastReply = replies[replies.length - 1]
  // El último total_tokens es lo que ocupa hoy la conversación en la ventana de contexto
  const contextUsed = lastReply?.usage.total_tokens ?? 0
  const contextPct = (contextUsed / CONTEXT_WINDOW) * 100

  const chartReplies = replies.slice(-CHART_REPLIES)
  const chartMax = Math.max(1, ...chartReplies.flatMap((m) => [m.usage.prompt_tokens, m.usage.completion_tokens]))

  return (
    <div className="window" id="win">
      <div className="titlebar">
        <svg className="logo" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="7" r="4" fill="#7ed957" />
          <path d="M2 20c0-4 3-7 7-7s7 3 7 7z" fill="#3fae2a" />
          <circle cx="16" cy="8" r="3.4" fill="#8cc4ff" />
          <path d="M11 20c.3-3.6 2.4-6 5-6s5 2.4 5 6z" fill="#2f86e8" />
        </svg>
        <h1>Asistente IA - Conversación</h1>
        <div className="winbtns" aria-hidden="true">
          <span className="winbtn">_</span>
          <span className="winbtn">□</span>
          <span className="winbtn close">×</span>
        </div>
      </div>

      <nav className="menubar" aria-label="Menú">
        <span>Archivo</span>
        <span>Editar</span>
        <span>Acciones</span>
        <span>Herramientas</span>
        <span>Ayuda</span>
      </nav>

      <div className="body">
        {/* Contactos */}
        <aside className="panel contacts" aria-label="Contactos y conversaciones">
          <div className="me">
            <div className="avatar av-sm">
              <div className="pic" style={{ background: 'linear-gradient(135deg,#f3a35c,#d9662b)' }}>
                TÚ
              </div>
            </div>
            <div className="me-info">
              <span className="me-name">
                Tú <span className="me-status">(Disponible)</span>
              </span>
            </div>
          </div>
          <div className="group">Conversaciones (1)</div>
          <ul className="clist">
            <li>
              <button type="button" className="citem" aria-current={true}>
                <span className="dot" aria-hidden="true" />
                <span className="cmeta">
                  <span className="cname">Asistente IA</span>
                  <span className="cpm">{lastChat ? lastChat.text : 'Sin mensajes'}</span>
                </span>
                <span className="ctok">{fmt(grandTotal)}</span>
              </button>
            </li>
          </ul>
        </aside>

        {/* Conversación */}
        <main className="panel convo">
          <div className="to">
            <span>Para:</span>
            <b>Asistente IA</b>
            <span className="email">&lt;asistente@ia.live&gt;</span>
          </div>

          <div className="toolbar" role="toolbar" aria-label="Acciones de conversación">
            <button
              type="button"
              className="tbtn"
              title="Borrar conversación"
              onClick={clearConversation}
              disabled={loading || messages.length === 0}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="#2a62c9" strokeWidth="2" aria-hidden="true">
                <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
              </svg>
              <span>Borrar</span>
            </button>
          </div>

          <div
            className="history"
            id="history"
            role="log"
            aria-live="polite"
            aria-label="Historial de mensajes"
            ref={historyRef}
          >
            {messages.length === 0 && <div className="sys">No hay mensajes todavía. Escribe algo para empezar.</div>}
            {messages.map((m) =>
              m.from === 'sys' ? (
                <div key={m.id} className="sys" role="alert">
                  {m.text}
                </div>
              ) : (
                <div key={m.id} className={`msg ${m.from}`}>
                  <div className="says">
                    <span>
                      <b>{m.from === 'me' ? 'Tú' : 'Asistente IA'}</b> dice ({m.time}):
                    </span>
                    {m.usage && (
                      <span
                        className="tk"
                        title={`Prompt ${fmt(m.usage.prompt_tokens)} · Completado ${fmt(m.usage.completion_tokens)}`}
                      >
                        {fmt(m.usage.total_tokens)} tokens
                      </span>
                    )}
                  </div>
                  <div className="text" style={{ whiteSpace: 'pre-wrap' }}>
                    {m.text}
                  </div>
                </div>
              ),
            )}
          </div>

          <div className="compose">
            <div className="inputrow">
              <textarea
                id="input"
                placeholder="Escribe un mensaje..."
                aria-label="Escribe un mensaje"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <div className="send">
                <button type="button" className="xpbtn" onClick={send} disabled={loading || !input.trim()}>
                  Enviar
                </button>
              </div>
            </div>
            <div className="statusbar" aria-live="polite">
              {loading ? (
                <span className="typing">
                  <span className="pen" aria-hidden="true">
                    ✎
                  </span>{' '}
                  Asistente IA está pensando…
                </span>
              ) : (
                'Listo para chatear.'
              )}
            </div>
          </div>
        </main>

        {/* Estadísticas: acumulados de la conversación + métricas de la última respuesta */}
        <aside className="panel stats" aria-label="Estadísticas de consumo de tokens">
          <fieldset>
            <legend>Esta conversación</legend>
            <div>
              <div className="big">{fmt(grandTotal)}</div>
              <div className="sub">tokens consumidos (total)</div>
            </div>
            <div className="split" aria-hidden="true">
              <div className="in" style={{ width: `${grandTotal ? (promptTotal / grandTotal) * 100 : 50}%` }} />
              <div className="out" style={{ width: `${grandTotal ? (completionTotal / grandTotal) * 100 : 50}%` }} />
            </div>
            <div className="row">
              <span>Tokens de prompt</span>
              <span className="v">{fmt(promptTotal)}</span>
            </div>
            <div className="row">
              <span>Tokens de completado</span>
              <span className="v">{fmt(completionTotal)}</span>
            </div>
            <div className="row">
              <span>Total combinado</span>
              <span className="v">{fmt(grandTotal)}</span>
            </div>
            <div className="row">
              <span>Coste estimado</span>
              <span className="v">${cost.toFixed(4)}</span>
            </div>
            <div className="row">
              <span>Mensajes</span>
              <span className="v">{chatMessages.length}</span>
            </div>
          </fieldset>

          <fieldset>
            <legend>Última respuesta</legend>
            <div className="row">
              <span>Modelo</span>
              <span className="v">{lastReply?.model ?? '—'}</span>
            </div>
            <div className="row">
              <span>Tiempo de respuesta</span>
              <span className="v">
                {lastReply?.responseMs !== undefined ? `${(lastReply.responseMs / 1000).toFixed(2)} s` : '—'}
              </span>
            </div>
            <div className="row">
              <span>Velocidad</span>
              <span className="v">
                {lastReply?.tokensPerSec !== undefined ? `${lastReply.tokensPerSec.toFixed(1)} tok/s` : '—'}
              </span>
            </div>
          </fieldset>

          <fieldset>
            <legend>Ventana de contexto</legend>
            <div
              className={`xpbar${contextPct >= 85 ? ' danger' : contextPct >= 60 ? ' warn' : ''}`}
              role="progressbar"
              aria-label="Uso de la ventana de contexto"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(contextPct)}
            >
              <i style={{ width: `${Math.min(100, contextPct)}%` }} />
            </div>
            <div className="row">
              <span className="sub">
                {fmt(contextUsed)} / {fmt(CONTEXT_WINDOW)}
              </span>
              <span className="v">{contextPct.toFixed(1)}%</span>
            </div>
          </fieldset>

          <fieldset>
            <legend>Tokens por respuesta</legend>
            <div className="chart" aria-hidden="true">
              {chartReplies.flatMap((m) => [
                <div
                  key={`${m.id}-in`}
                  style={{ height: `${Math.max(4, (m.usage.prompt_tokens / chartMax) * 100)}%` }}
                  title={`Prompt: ${fmt(m.usage.prompt_tokens)} tokens`}
                />,
                <div
                  key={`${m.id}-out`}
                  className="me"
                  style={{ height: `${Math.max(4, (m.usage.completion_tokens / chartMax) * 100)}%` }}
                  title={`Completado: ${fmt(m.usage.completion_tokens)} tokens`}
                />,
              ])}
            </div>
            <div className="legend">
              <span>
                <i style={{ background: 'var(--blue)' }} />
                Prompt
              </span>
              <span>
                <i style={{ background: 'var(--green)' }} />
                Completado
              </span>
            </div>
          </fieldset>
        </aside>
      </div>
    </div>
  )
}