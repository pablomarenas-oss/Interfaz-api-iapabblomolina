// Extrae el CSS del diseño "Messenger" desde el HTML descargado de v0
// y lo guarda en app/messenger.css.
// Uso: node scripts/extract-messenger-css.mjs index.html
import fs from 'node:fs'

const input = process.argv[2] ?? 'index.html'
let html = fs.readFileSync(input, 'utf8')

// Si el archivo es el envoltorio de v0 (un <iframe srcdoc="..."> con el HTML escapado),
// se desescapa para poder leer el <style> real.
const wrapped = html.match(/srcdoc="([^"]*)"/)
if (wrapped) {
  html = wrapped[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
  .map((m) => m[1])
  .find((block) => block.includes('--blue-dark') && block.includes('.window'))

if (!css) {
  console.error('No encontré el CSS del Messenger en', input)
  process.exit(1)
}

fs.mkdirSync('app', { recursive: true })
fs.writeFileSync('app/messenger.css', css.trim() + '\n')
console.log(`OK -> app/messenger.css (${css.trim().length} caracteres)`)