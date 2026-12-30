// AI temperature forecast for the wood kiln journal.
//
// The browser sends the recent firing record after every entry; this
// function asks Agnes (OpenAI-compatible) for a structured forecast and
// validates the numbers before returning them. The API key lives only in
// the Pages project's secret environment variable, never in the repo or
// the browser. The prompt is built here from structured fields only, so
// callers cannot turn the endpoint into a general chat proxy.

interface Env {
  AGNES_API_KEY?: string
  AGNES_BASE_URL?: string
  AGNES_MODEL?: string
}

interface EntryInput {
  minutesAgo: number
  kind: 'temperature' | 'fan' | 'wood' | 'damper'
  value?: number | string
}

interface ForecastInput {
  name?: string
  entries: EntryInput[]
  local?: {
    current?: number
    ratePer10?: number
    points?: { minutes: number; low: number; value: number; high: number }[]
    targets?: { value: number; reached: boolean; minutes: number | null }[]
    unsettledReason?: string
  }
}

const DEFAULT_BASE_URL = 'https://apihub.agnes-ai.com/v1'
const DEFAULT_MODEL = 'agnes-3.0-flash'
const MAX_BODY_BYTES = 32768
const MAX_ENTRIES = 80

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value))
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseInput(raw: unknown): ForecastInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const input = raw as ForecastInput
  if (!Array.isArray(input.entries) || input.entries.length > MAX_ENTRIES) return undefined
  for (const entry of input.entries) {
    if (!entry || typeof entry !== 'object') return undefined
    if (!finite(entry.minutesAgo) || entry.minutesAgo < 0 || entry.minutesAgo > 60 * 72) return undefined
    if (!['temperature', 'fan', 'wood', 'damper'].includes(entry.kind)) return undefined
    if (entry.kind === 'temperature' && (!finite(entry.value) || entry.value < 0 || entry.value > 2000)) return undefined
    if (entry.kind === 'fan' && entry.value !== undefined
      && (!finite(entry.value) || entry.value < 0 || entry.value > 220)) return undefined
    if (entry.kind === 'damper' && entry.value !== '开' && entry.value !== '关') return undefined
  }
  if (!input.entries.some(e => e.kind === 'temperature')) return undefined
  return input
}

function describe(entry: EntryInput) {
  const when = entry.minutesAgo < 1 ? '刚刚' : Math.round(entry.minutesAgo) + '分钟前'
  switch (entry.kind) {
    case 'temperature': return `${when} 温度 ${entry.value}°C`
    case 'fan': return `${when} 风机 ${entry.value ?? '?'}V`
    case 'wood': return `${when} 添柴`
    case 'damper': return `${when} 闸板${entry.value}`
  }
}

function buildPrompt(input: ForecastInput) {
  const lines = input.entries.map(describe).join('\n')
  const local = input.local
  const localText = local?.points?.length
    ? `\n本机统计模型参考（趋势外推）：预计现在约 ${local.current ?? '?'}°C，升温速度约 ${local.ratePer10 ?? '?'}°C/10分钟，`
      + local.points.map(p => `${p.minutes}分钟后 ${p.low}–${p.high}°C`).join('，')
      + (local.unsettledReason ? `。注意：${local.unsettledReason}，趋势未稳。` : '。')
    : ''
  return `你是一位柴烧汝瓷的老窑工，正在帮窑边的人预测窑温。

这座窑的实际情况：
- 半方马蹄窑，两个添柴口，三个人烧，风机是可控硅调速器，记录的数值是输出电压（0–220V），不是转速。
- 650°C 左右开始架风机，1000°C 上下风机推到 200V 左右。
- 添柴开门会先降温，关门开风机后仍然先降后升，要看 10–15 分钟趋势，不能按瞬时表显判断。
- 釉成熟约 1220–1240°C，停火以火照（测温锥）为准，温度只是参考。
- 闸板的作用随阶段变化，不要武断判断方向。

最近的烧制记录（从早到晚）：
${lines}
${localText}

请结合记录和这座窑的脾气，预测接下来温度。要求：
- 给 10、15、30 分钟后的温度区间（low/high，整数°C），区间要诚实反映不确定性，刚添柴/调风机/动闸板时区间放宽。
- 估算到 1220°C 和 1240°C 还需要多少分钟（整数）；已经达到填 0；按当前趋势到不了填 null。
- advice：一句窑边的实在话，接下来该注意什么（比如等趋势稳了再动风机、准备添柴、看火照），不超过 40 字，不要空话。
- confidence：高/中/低。
只输出 JSON，不要解释，格式：
{"points":[{"minutes":10,"low":0,"high":0},{"minutes":15,"low":0,"high":0},{"minutes":30,"low":0,"high":0}],"eta1220":0,"eta1240":0,"advice":"","confidence":"中"}`
}

interface AiForecast {
  points: { minutes: number; low: number; high: number }[]
  eta1220: number | null
  eta1240: number | null
  advice: string
  confidence: string
}

function parseAiForecast(text: string, current: number): AiForecast | undefined {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    return undefined
  }
  if (!Array.isArray(raw.points)) return undefined
  const points: AiForecast['points'] = []
  for (const minutes of [10, 15, 30]) {
    const point = raw.points.find(
      (p): p is Record<string, unknown> =>
        !!p && typeof p === 'object' && (p as Record<string, unknown>).minutes === minutes,
    )
    if (!point || !finite(point.low) || !finite(point.high)) return undefined
    // Keep the model honest: a half hour cannot move this kiln by hundreds
    // of degrees, and the interval must contain its own centre.
    const low = Math.round(clamp(point.low, Math.max(0, current - 160), current + 200))
    const high = Math.round(clamp(point.high, Math.max(0, current - 160), current + 220))
    if (high < low) return undefined
    points.push({ minutes, low, high: Math.max(high, low + 5) })
  }
  const eta = (value: unknown) =>
    value === null ? null : finite(value) ? Math.round(clamp(value, 0, 240)) : undefined
  const eta1220 = eta(raw.eta1220)
  const eta1240 = eta(raw.eta1240)
  if (eta1220 === undefined || eta1240 === undefined) return undefined
  const advice = typeof raw.advice === 'string' ? raw.advice.trim().slice(0, 80) : ''
  const confidence = ['高', '中', '低'].includes(raw.confidence as string)
    ? raw.confidence as string : '中'
  return { points, eta1220, eta1240, advice, confidence }
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context
  // Browsers send Origin on POST; only serve the journal's own pages.
  const origin = request.headers.get('origin')
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) return json({ error: 'forbidden' }, 403)
    } catch {
      return json({ error: 'forbidden' }, 403)
    }
  }
  if (!env.AGNES_API_KEY) return json({ error: 'ai-not-configured' }, 503)

  const body = await request.text()
  if (body.length > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413)
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return json({ error: 'bad-json' }, 400)
  }
  const input = parseInput(parsed)
  if (!input) return json({ error: 'bad-input' }, 400)

  const lastTemperature = [...input.entries].reverse().find(e => e.kind === 'temperature')
  const current = finite(input.local?.current) ? input.local.current : Number(lastTemperature?.value ?? 0)
  const baseUrl = (env.AGNES_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')
  const model = env.AGNES_MODEL || DEFAULT_MODEL

  let response: Response
  try {
    response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + env.AGNES_API_KEY,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'user', content: buildPrompt(input) }],
      }),
      signal: AbortSignal.timeout(25000),
    })
  } catch {
    return json({ error: 'ai-unreachable' }, 502)
  }
  if (!response.ok) return json({ error: 'ai-error', status: response.status }, 502)

  const data = await response.json().catch(() => undefined) as
    { choices?: { message?: { content?: string } }[] } | undefined
  const text = data?.choices?.[0]?.message?.content
  const forecast = typeof text === 'string' ? parseAiForecast(text, current) : undefined
  if (!forecast) return json({ error: 'ai-bad-output' }, 502)
  return json({ ...forecast, model, provider: 'agnes' })
}
