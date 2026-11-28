// Servidor SOLO PARA PRUEBAS LOCALES: imita la parte de Supabase que usa la app
// (login con email/contraseña y la API REST de tablas y funciones) sobre un Postgres local,
// aplicando las mismas políticas de seguridad (RLS) del script real.
// No se usa en producción.
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'

const PORT = Number(process.env.PORT ?? 54321)
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/bar' })
pg.types.setTypeParser(1700, (v) => v) // numeric como texto (igual que PostgREST → JSON number abajo)
pg.types.setTypeParser(1082, (v) => v) // date como texto
pool.on('error', (e) => console.error('pool error (ignorado):', e.message))
const SECRET = 'dev-secret'
const IDENT = /^[a-z_][a-z0-9_]*$/

const b64u = (b) => Buffer.from(b).toString('base64url')
function sign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64u(JSON.stringify(payload))
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')
  return `${h}.${p}.${s}`
}
function verify(token) {
  const [h, p, s] = (token ?? '').split('.')
  if (!s) return null
  const exp = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')
  if (exp !== s) return null
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
  if (payload.exp && payload.exp * 1000 < Date.now()) return null
  return payload
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...cors, ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, x-client-info, content-type, prefer, accept-profile, content-profile, range, x-supabase-api-version, accept',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS, HEAD',
  'Access-Control-Expose-Headers': 'Content-Range',
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks).toString()
  return raw ? JSON.parse(raw) : null
}

function session(user) {
  const now = Math.floor(Date.now() / 1000)
  const access_token = sign({ sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, exp: now + 3600, iat: now })
  return {
    access_token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: b64u(user.id),
    user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: user.created_at },
  }
}

async function auth(req, res, url) {
  const path = url.pathname.replace('/auth/v1', '')
  if (path === '/health') return send(res, 200, { name: 'mock', version: '1' })
  if (path === '/token') {
    const body = await readBody(req)
    const grant = url.searchParams.get('grant_type')
    let r
    if (grant === 'password') {
      r = await pool.query('select id,email,created_at from auth.users where lower(email)=lower($1) and encrypted_password = crypt($2, encrypted_password)', [body.email, body.password])
    } else if (grant === 'refresh_token') {
      r = await pool.query('select id,email,created_at from auth.users where id=$1', [Buffer.from(body.refresh_token, 'base64url').toString()])
    }
    if (!r?.rows[0]) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' })
    return send(res, 200, session(r.rows[0]))
  }
  if (path === '/user') {
    const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /i, ''))
    if (!claims) return send(res, 401, { msg: 'invalid JWT' })
    const r = await pool.query('select id,email,created_at from auth.users where id=$1', [claims.sub])
    return send(res, 200, session(r.rows[0]).user)
  }
  if (path === '/logout') return send(res, 204)
  return send(res, 404, { msg: 'not found' })
}

function parseValue(v) {
  if (v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1)
  return v
}
function splitList(s) {
  const out = []; let cur = ''; let q = false
  for (const ch of s) {
    if (ch === '"') { q = !q; continue }
    if (ch === ',' && !q) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  out.push(cur)
  return out
}

function buildWhere(params, values) {
  const conds = []
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue
    if (!IDENT.test(key)) throw Object.assign(new Error(`bad column ${key}`), { status: 400 })
    const m = raw.match(/^(not\.)?(eq|neq|gt|gte|lt|lte|in|is|like|ilike)\.(.*)$/s)
    if (!m) throw Object.assign(new Error(`bad filter ${raw}`), { status: 400 })
    const [, not, op, val] = m
    let c
    if (op === 'in') {
      const list = splitList(val.replace(/^\(|\)$/g, '')).map(parseValue)
      values.push(list)
      c = `"${key}"::text = any($${values.length}::text[])`
    } else if (op === 'is') {
      c = `"${key}" is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`
    } else {
      const sqlOp = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' }[op]
      values.push(op.endsWith('like') ? parseValue(val).replace(/\*/g, '%') : parseValue(val))
      c = `"${key}" ${sqlOp} $${values.length}`
    }
    conds.push(not ? `not (${c})` : c)
  }
  return conds.length ? ` where ${conds.join(' and ')}` : ''
}

function pgError(e) {
  const status = e.status ?? (e.code === '42501' ? 403 : e.code === '23505' || e.code === '23503' ? 409 : e.code === 'PGRST116' ? 406 : 400)
  return [status, { message: e.message, code: e.code ?? 'PGRST', details: e.detail ?? null, hint: e.hint ?? null }]
}

async function rest(req, res, url) {
  const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /i, ''))
  const role = claims ? 'authenticated' : 'anon'
  const path = url.pathname.replace('/rest/v1/', '')
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(`set local role ${role}`)
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? { role: 'anon' })])
    const wantsObject = (req.headers.accept ?? '').includes('vnd.pgrst.object')
    const prefer = req.headers.prefer ?? ''
    let rows
    let status = 200

    if (path.startsWith('rpc/')) {
      const fn = path.slice(4)
      if (!IDENT.test(fn)) throw Object.assign(new Error('bad fn'), { status: 400 })
      const body = (await readBody(req)) ?? {}
      const info = await client.query(
        `select t.typtype, t.typname from pg_proc p join pg_type t on t.oid = p.prorettype join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname=$1 limit 1`, [fn])
      if (!info.rows[0]) throw Object.assign(new Error(`function ${fn} not found`), { status: 404, code: 'PGRST202' })
      const keys = Object.keys(body)
      keys.forEach((k) => { if (!IDENT.test(k)) throw new Error('bad arg') })
      const args = keys.map((k, i) => `"${k}" := $${i + 1}`).join(', ')
      const vals = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]))
      const { typtype, typname } = info.rows[0]
      let result
      if (typtype === 'c') {
        const r = await client.query(`select * from public."${fn}"(${args})`, vals)
        result = r.rows[0] ?? null
      } else {
        const r = await client.query(`select public."${fn}"(${args}) as r`, vals)
        result = typname === 'void' ? null : r.rows[0]?.r ?? null
      }
      await client.query('commit')
      if (typname === 'void') return send(res, 204)
      return send(res, 200, normalize(result))
    }

    const table = path.split('/')[0]
    if (!IDENT.test(table)) throw Object.assign(new Error('bad table'), { status: 400 })
    const values = []

    if (req.method === 'GET' || req.method === 'HEAD') {
      const select = url.searchParams.get('select') ?? '*'
      const cols = select === '*' ? '*' : select.split(',').map((c) => { if (!IDENT.test(c.trim())) throw new Error(`bad select ${c}`); return `"${c.trim()}"` }).join(', ')
      let sql = `select ${cols} from public."${table}"` + buildWhere(url.searchParams, values)
      const order = url.searchParams.get('order')
      if (order) {
        sql += ' order by ' + order.split(',').map((o) => {
          const [c, dir] = o.split('.')
          if (!IDENT.test(c)) throw new Error('bad order')
          return `"${c}" ${dir === 'desc' ? 'desc' : 'asc'}`
        }).join(', ')
      }
      const limit = url.searchParams.get('limit')
      const offset = url.searchParams.get('offset')
      if (limit) sql += ` limit ${Number(limit)}`
      if (offset) sql += ` offset ${Number(offset)}`
      rows = (await client.query(sql, values)).rows
    } else if (req.method === 'POST') {
      const body = await readBody(req)
      const list = Array.isArray(body) ? body : [body]
      const keys = [...new Set(list.flatMap((r) => Object.keys(r)))]
      keys.forEach((k) => { if (!IDENT.test(k)) throw new Error('bad col') })
      const tuples = list.map((r) => `(${keys.map((k) => { values.push(r[k] !== null && typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k] ?? null); return r[k] === undefined ? 'default' : `$${values.length}` }).join(', ')})`)
      rows = (await client.query(`insert into public."${table}" (${keys.map((k) => `"${k}"`).join(', ')}) values ${tuples.join(', ')} returning *`, values)).rows
      status = 201
    } else if (req.method === 'PATCH') {
      const body = await readBody(req)
      const sets = Object.keys(body).map((k) => { if (!IDENT.test(k)) throw new Error('bad col'); values.push(body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]); return `"${k}" = $${values.length}` })
      rows = (await client.query(`update public."${table}" set ${sets.join(', ')}` + buildWhere(url.searchParams, values) + ' returning *', values)).rows
    } else if (req.method === 'DELETE') {
      rows = (await client.query(`delete from public."${table}"` + buildWhere(url.searchParams, values) + ' returning *', values)).rows
    }
    await client.query('commit')
    rows = rows.map(normalize)
    if (req.method !== 'GET' && !prefer.includes('return=representation')) return send(res, status === 201 ? 201 : 204)
    if (wantsObject) {
      if (rows.length !== 1) return send(res, 406, { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116', details: `The result contains ${rows.length} rows`, hint: null })
      return send(res, status, rows[0])
    }
    return send(res, status, rows, { 'Content-Range': `0-${Math.max(0, rows.length - 1)}/*` })
  } catch (e) {
    await client.query('rollback').catch(() => {})
    const [status, body] = pgError(e)
    return send(res, status, body)
  } finally {
    client.release()
  }
}

// numeric llega como texto: lo pasamos a número como hace PostgREST
function normalize(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row
  const out = {}
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'string' && /^-?\d+\.\d+$/.test(v) ? Number(v) : v instanceof Date ? v.toISOString() : v
  return out
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  if (req.method === 'OPTIONS') return send(res, 204)
  try {
    if (url.pathname.startsWith('/auth/v1')) return await auth(req, res, url)
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url)
    send(res, 404, { message: 'not found' })
  } catch (e) {
    send(res, 500, { message: String(e?.message ?? e) })
  }
}).listen(PORT, () => console.log(`mock supabase en http://localhost:${PORT}`))
