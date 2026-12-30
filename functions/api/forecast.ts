// Optional kiln commentary. Only validated log data enters the prompt.
interface Env {
  AGNES_API_KEY?: string
  AGNES_BASE_URL?: string
  AGNES_MODEL?: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
}

interface EntryInput {
  minutesAgo: number
  kind: 'temperature' | 'fan' | 'wood' | 'damper' | 'door' | 'ignition' | 'cone' | 'finish'
  value?: number | string
  fanMode?: 'voltage' | 'legacy'
  confirmed?: true
}

interface ForecastInput {
  entries: EntryInput[]
  local?: {
    current: number
    ratePer10: number
    points: { minutes: number; low: number; high: number }[]
    bias?: number
    unsettledReason?: string
  }
}

const DEFAULT_BASE_URL = 'https://apihub.agnes-ai.com/v1'
const DEFAULT_MODEL = 'agnes-3.0-flash'
// Fallback when Agnes rate-limits Cloudflare egress IPs. Flash-Lite's free
// tier (~500 req/day) fits a firing; 2.5 Flash free tier is ~20/day.
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest'
const MAX_BODY_BYTES = 32768
const MAX_ENTRIES = 60
const HORIZONS = [10, 15, 30]
const MAX_MINUTES_AGO = 144_000_000_000 // Full supported range of past application dates.

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function inRange(value: unknown, low: number, high: number): value is number {
  return finite(value) && value >= low && value <= high
}

function integerInRange(value: unknown, max: number): value is number {
  return inRange(value, 0, max) && Number.isInteger(value)
}

function validEntry(entry: EntryInput, previousAge: number) {
  if (!entry || typeof entry !== 'object' || !inRange(entry.minutesAgo, 0, previousAge)) return false
  if (entry.kind !== 'fan' && entry.fanMode !== undefined) return false
  if (entry.confirmed !== undefined && (entry.confirmed !== true || entry.kind !== 'fan' || entry.fanMode !== 'voltage')) return false
  switch (entry.kind) {
    case 'temperature': return integerInRange(entry.value, 2000)
    case 'fan': return (entry.fanMode === 'voltage' || entry.fanMode === 'legacy')
      && integerInRange(entry.value, entry.fanMode === 'legacy' ? 5 : 220)
    case 'door': return entry.value === '留缝' || entry.value === '关闭'
    case 'damper': return entry.value === '开' || entry.value === '关'
    case 'cone': return entry.value === '未倒' || entry.value === '倒了'
    case 'finish':
    case 'ignition':
    case 'wood': return entry.value === undefined
    default: return false
  }
}

function parseInput(raw: unknown): ForecastInput | undefined {
  if (!raw || typeof raw !== 'object') return
  const input = raw as ForecastInput
  if (!Array.isArray(input.entries) || input.entries.length > MAX_ENTRIES) return
  let previousAge = MAX_MINUTES_AGO
  for (const entry of input.entries) {
    if (!validEntry(entry, previousAge)) return
    previousAge = entry.minutesAgo
  }
  if (!input.entries.some(e => e.kind === 'temperature')) return

  const local = input.local
  if (local !== undefined) {
    if (!local || typeof local !== 'object'
      || !integerInRange(local.current, 2000)
      || !inRange(local.ratePer10, -60, 60)
      || !Array.isArray(local.points) || local.points.length !== HORIZONS.length
      || !local.points.every((p, i) => p && p.minutes === HORIZONS[i]
        && integerInRange(p.low, 2000) && integerInRange(p.high, 2000) && p.low <= p.high)
      || (local.bias !== undefined && !inRange(local.bias, -100, 100))
      || (local.unsettledReason !== undefined && !['刚添柴', '刚调风机', '刚动闸板', '刚关窑门', '窑门刚留缝'].includes(local.unsettledReason))) return
  }

  return input
}

async function readInput(request: Request): Promise<ForecastInput | Response> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ error: 'unsupported-media-type' }, 415)
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413)
  const reader = request.body?.getReader()
  if (!reader) return json({ error: 'bad-json' }, 400)

  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {})
        return json({ error: 'too-large' }, 413)
      }
      body += decoder.decode(value, { stream: true })
    }
    return parseInput(JSON.parse(body + decoder.decode())) ?? json({ error: 'bad-input' }, 400)
  } catch {
    return json({ error: 'bad-json' }, 400)
  } finally {
    reader.releaseLock()
  }
}

function describe(entry: EntryInput) {
  const when = entry.minutesAgo < 1 ? '基准时刻' : '基准前 ' + Math.round(entry.minutesAgo) + ' 分钟'
  switch (entry.kind) {
    case 'temperature': return `${when} 温度 ${entry.value}°C`
    case 'fan': return entry.fanMode === 'legacy' ? `${when} 风机旧档位 ${entry.value}` : `${when} ${entry.confirmed ? '确认' : '记录'}风机电压 ${entry.value}V`
    case 'wood': return `${when} 添柴`
    case 'ignition': return `${when} 点火`
    case 'door': return `${when} 窑门${entry.value}`
    case 'damper': return `${when} 闸板${entry.value}`
    case 'cone': return `${when} 看火照${entry.value}`
    case 'finish': return `${when} 驻火`
  }
}

function buildPrompt(input: ForecastInput) {
  const lines = input.entries.map(describe).join('\n')
  const local = input.local
  const localText = local
    ? `\n本机统计模型参考（趋势外推）：基准时刻约 ${local.current}°C，近期升温趋势约 ${local.ratePer10}°C/10分钟，`
      + local.points.map(p => `${p.minutes}分钟后 ${p.low}–${p.high}°C`).join('，')
      + (local.unsettledReason ? `。注意：${local.unsettledReason}，趋势未稳。` : '。')
      + (local.bias ? `\n校准反馈：本场此前预测平均偏差 ${local.bias > 0 ? '+' : ''}${Math.round(local.bias)}°C（正=实际比预测高，预测偏低），仅用于解释趋势。` : '')
    : ''
  return `你是一位柴烧汝瓷的老窑工，正在解释窑边的实测和本机趋势。

这座窑的实际情况：
- 半方马蹄窑，两个添柴口，三个人烧，风机是可控硅调速器，记录的数值是输出电压（0–220V），不是转速。
- 650°C 左右开始架风机，1020°C 还原合闸板，风机调至 200V。
- 一把柴的升温是 S 形：刚添柴柴还没烧透，温度先降；然后慢慢升；燃烧充分后升得快；柴烧少了又慢下来，最后停住甚至掉头。不添柴不会一直按当前速度爬。
- 添柴开门会先降温，关门开风机后仍然先降后升，要看 10–15 分钟趋势，不能按瞬时表显判断。
- 釉成熟约 1220–1240°C，停火以火照（测温锥）为准，温度只是参考。
- 闸板的作用随阶段变化，不要武断判断方向。
- 点火初期窑门留缝，便于点火和排湿；约 500°C 后关窑门，窑膛密闭条件改变。刚关窑门时温度会先降，之后观察 10–15 分钟趋势，不要预测立刻大涨。刚留缝只放宽区间，不能据此判断升降。
- 点火记录用于判断烧制已进行多久，以最早的点火为准；点火本身不用于调整升降方向或判断趋势未稳。

烧制记录（从早到晚）：
${lines}
${localText}

解释实测走势或给一句窑边观察建议，不超过 40 字。不要给温度、时间、数值、区间或到温预测。
如果走势提示可能漏记添柴、风机或闸板操作，给出对应提示类型。证据不足时填 null。
只输出 JSON，格式为 {"advice":"","possibleMissing":null}。possibleMissing 可为 "wood"、"fan"、"damper" 或 null。`
}

function parseAdvice(text: string) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown> | null
    const advice = typeof raw?.advice === 'string' ? raw.advice.trim() : ''
    if (!advice || advice.length > 40 || /[\p{N}°℃℉]|[零〇一二两三四五六七八九十百千]+[度分秒伏]/u.test(advice)) return
    const possibleMissing = raw?.possibleMissing
    if (possibleMissing !== null && possibleMissing !== 'wood' && possibleMissing !== 'fan' && possibleMissing !== 'damper') return
    return { advice, possibleMissing }
  } catch {
    return
  }
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    return await handlePost(context)
  } catch (error) {
    // Surface the failure as JSON instead of Cloudflare's plain 502 page;
    // the message never contains the API key.
    return json({ error: 'function-error', detail: String(error).slice(0, 200) }, 500)
  }
}

async function handlePost(context: { request: Request; env: Env }) {
  const { request, env } = context
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return json({ error: 'forbidden' }, 403)
  }

  const input = await readInput(request)
  if (input instanceof Response) return input
  const key = env.AGNES_API_KEY?.trim()
  if (!key) return json({ error: 'ai-not-configured' }, 503)

  const prompt = buildPrompt(input)
  const providers = [
    {
      name: 'agnes',
      baseUrl: (env.AGNES_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
      model: env.AGNES_MODEL?.trim() || DEFAULT_MODEL,
      key,
      attempts: 2,
    },
    ...(env.GEMINI_API_KEY?.trim()
      ? [{
          name: 'gemini',
          baseUrl: GEMINI_BASE_URL,
          model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
          key: env.GEMINI_API_KEY.trim(),
          attempts: 1,
        }]
      : []),
  ]
  let lastStatus: number | undefined
  let timedOut = false
  let badOutput = false
  let unreachable = false
  for (const provider of providers) {
    for (let attempt = 0; attempt < provider.attempts; attempt++) {
      if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 1000))
      const controller = new AbortController()
      // Keep the whole chain under Cloudflare's ~15s gateway limit; a longer
      // retry chain gets cut as a plain 502 before it can fall back.
      const timeout = setTimeout(() => controller.abort(), provider.name === 'agnes' ? 4000 : 6000)
      try {
        const response = await fetch(provider.baseUrl + '/chat/completions', {
          method: 'POST',
          redirect: 'error',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + provider.key,
            'user-agent': 'kiln-log/1.0 (+https://kiln.openserve.cloud)',
          },
          body: JSON.stringify({
            model: provider.model,
            temperature: 0.2,
            messages: [{ role: 'user', content: prompt }],
          }),
          signal: controller.signal,
        })
        if (!response.ok) {
          lastStatus = response.status
          // Only 429/5xx are worth a retry or the fallback provider.
          if (response.status !== 429 && response.status < 500) break
          continue
        }
        const data = await response.json().catch(reason => {
          if (controller.signal.aborted) throw reason
          return undefined
        }) as { choices?: { message?: { content?: unknown } }[] } | undefined
        const text = data?.choices?.[0]?.message?.content
        const forecast = typeof text === 'string' ? parseAdvice(text) : undefined
        if (!forecast) { badOutput = true; break }
        return json({ ...forecast, model: provider.model, provider: provider.name })
      } catch {
        timedOut = controller.signal.aborted
        if (!timedOut) unreachable = true
      } finally {
        clearTimeout(timeout)
      }
    }
  }
  if (badOutput) return json({ error: 'ai-bad-output' }, 502)
  if (unreachable && lastStatus === undefined) return json({ error: 'ai-unreachable' }, 502)
  return timedOut && lastStatus === undefined
    ? json({ error: 'ai-timeout' }, 504)
    : json({ error: 'ai-error', status: lastStatus }, 502)
}
