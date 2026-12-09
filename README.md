# Interfaz-api-iapabblomolina

Chat estilo Messenger de Windows XP que conversa con un LLM real a través de [Groq](https://groq.com) y muestra en todo momento el consumo de tokens.

## Qué hace

- Envía cada mensaje a `/api/chat` (ruta de Next.js) que llama a Groq con `fetch` — sin SDKs — usando el modelo `qwen/qwen3.8-27b`.
- La API es stateless: en cada petición se manda el historial completo de la conversación.
- Muestra un indicador "pensando…" mientras espera y avisos claros en español si algo falla (clave inválida, modelo no disponible, límite de uso, sin conexión…).
- Panel de métricas: tokens de prompt, de completado y total acumulados; coste estimado; modelo, tiempo de respuesta y tokens/segundo de la última respuesta; uso de la ventana de contexto (131.072 tokens) y gráfico de tokens por respuesta.
- La conversación se guarda en `localStorage`: sobrevive a recargar la página y se puede borrar con el botón **Borrar**.

## Configuración

Requisitos: Node.js 20+ y [pnpm](https://pnpm.io).

1. Instala las dependencias:

   ```bash
   pnpm install
   ```

2. Crea una API key en <https://console.groq.com/keys> y guárdala en un archivo `.env.local` en la raíz del proyecto:

   ```bash
   GROQ_API_KEY=tu_clave_aqui
   ```

   `.env.local` está en `.gitignore`: la clave solo vive en el servidor y nunca se sube al repositorio.

3. (Opcional) Comprueba que la clave funciona:

   ```bash
   node --env-file=.env.local scripts/test-groq.mjs
   ```

## Ejecutar

```bash
pnpm dev
```

Abre <http://localhost:3000>. Si cambias `.env.local`, reinicia el servidor para que tome la nueva clave.

Para una build de producción: `pnpm build && pnpm start`.
