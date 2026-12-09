// Prueba rápida: confirma que la API key de Groq funciona.
// Uso: node --env-file=.env.local scripts/test-groq.mjs
const apiKey = process.env.GROQ_API_KEY

if (!apiKey) {
  console.error('❌ Falta GROQ_API_KEY en .env.local')
  process.exit(1)
}

const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    model: 'qwen/qwen3.8-27b',
    messages: [{ role: 'user', content: 'Responde solo con la palabra: OK' }],
  }),
})

console.log('Status HTTP:', res.status)
const data = await res.json()

if (!res.ok) {
  console.error('❌ Error de Groq:', data.error?.message ?? data)
  process.exit(1)
}

console.log('✅ La clave funciona')
console.log('Respuesta:', data.choices[0].message.content)
console.log('Uso de tokens (objeto usage):', data.usage)