// Custom dev server: json-server + json-server-auth + per-user ownership middleware.
//
// Endpoints (all require Authorization: Bearer <token> except /login, /register):
//   POST /login, /register   — public (json-server-auth)
//   GET  /services           — only services I own (providerId === me)
//   POST /services           — create with providerId = me
//   PATCH/DELETE /services/:id — only if providerId === me
//   GET  /bookings           — bookings where I'm provider OR customer
//   GET  /bookings/:id       — same
//   POST /bookings           — create with customerId = me; providerId taken from service
//   PATCH/DELETE /bookings/:id — only if I'm provider or customer
//
// Run: node scripts/server.mjs

import express from 'express'
import cors from 'cors'
import jwt from 'jsonwebtoken'
import jsonServer from 'json-server'
import auth from 'json-server-auth'

const PORT = 3001
const DB_PATH = 'db.json'

const app = express()
app.use(cors())
app.use(express.json())

// json-server router holds the in-memory DB + persistence
const router = jsonServer.router(DB_PATH)
app.db = router.db   // required by json-server-auth

// json-server-auth provides /login, /register and password hashing
app.use(auth)

/* ============== Auth middleware ============== */

function parseToken(req) {
  const header = req.headers.authorization || ''
  const match = header.match(/^Bearer\s+(.+)$/)
  if (!match) return null
  try {
    // json-server-auth signs with secret "secret-key-please-change"
    // by default. We just decode (verifying is overkill for dev).
    const decoded = jwt.decode(match[1])
    if (!decoded || typeof decoded === 'string') return null
    return { userId: Number(decoded.sub), email: decoded.email }
  } catch {
    return null
  }
}

function requireAuth(req, res, next) {
  const u = parseToken(req)
  if (!u) return res.status(401).json({ error: 'Authentication required' })
  req.user = u
  next()
}

/* ============== /services (mine — single-tenant) ============== */

app.get('/services', requireAuth, (req, res) => {
  const mine = router.db.get('services').value()
    .filter(s => Number(s.providerId) === req.user.userId)
  res.json(mine)
})

// json-server may store ids as number OR string depending on history. Match both.
function findById(collection, id) {
  return router.db.get(collection).value().find(x => String(x.id) === String(id))
}

app.get('/services/:id', requireAuth, (req, res) => {
  const s = findById('services', req.params.id)
  if (!s) return res.status(404).json({ error: 'Service not found' })
  if (Number(s.providerId) !== req.user.userId) {
    return res.status(403).json({ error: 'Not the owner' })
  }
  res.json(s)
})

app.post('/services', requireAuth, (req, res, next) => {
  // Force providerId to be current user — ignore anything client sent
  req.body.providerId = req.user.userId
  next()  // hand off to json-server router below
})

app.patch('/services/:id', requireAuth, (req, res, next) => {
  const s = findById('services', req.params.id)
  if (!s) return res.status(404).json({ error: 'Service not found' })
  if (Number(s.providerId) !== req.user.userId) {
    return res.status(403).json({ error: 'Not the owner' })
  }
  // Don't allow changing providerId
  delete req.body.providerId
  next()
})

app.delete('/services/:id', requireAuth, (req, res, next) => {
  const s = findById('services', req.params.id)
  if (!s) return res.status(404).json({ error: 'Service not found' })
  if (Number(s.providerId) !== req.user.userId) {
    return res.status(403).json({ error: 'Not the owner' })
  }
  next()
})

/* ============== /bookings (provider OR customer) ============== */

app.get('/bookings', requireAuth, (req, res) => {
  const me = req.user.userId
  const all = router.db.get('bookings').value()
  res.json(all.filter(b => Number(b.providerId) === me || Number(b.customerId) === me))
})

app.get('/bookings/:id', requireAuth, (req, res) => {
  const b = findById('bookings', req.params.id)
  if (!b) return res.status(404).json({ error: 'Booking not found' })
  const me = req.user.userId
  if (Number(b.providerId) !== me && Number(b.customerId) !== me) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  res.json(b)
})

app.post('/bookings', requireAuth, (req, res, next) => {
  // Single-tenant: the logged-in user is the owner of both sides of the booking.
  // They use the form to record an external client's appointment on their own service.
  req.body.customerId = req.user.userId

  const serviceId = req.body.serviceId
  if (!serviceId) return res.status(400).json({ error: 'serviceId is required' })
  const service = findById('services', serviceId)
  if (!service) return res.status(400).json({ error: 'Unknown serviceId' })
  if (Number(service.providerId) !== req.user.userId) {
    // Defence in depth: services are per-user, so this should already be impossible.
    return res.status(403).json({ error: 'Cannot book another user\'s service' })
  }
  req.body.providerId = Number(service.providerId)
  next()
})

app.patch('/bookings/:id', requireAuth, (req, res, next) => {
  const b = findById('bookings', req.params.id)
  if (!b) return res.status(404).json({ error: 'Booking not found' })
  const me = req.user.userId
  // Only the provider can modify a booking (status changes, etc.).
  // Customers are read-only — they can see it (GET) but not edit/cancel.
  if (Number(b.providerId) !== me) {
    return res.status(403).json({ error: 'Only the provider can modify this booking' })
  }
  // Lock ownership fields
  delete req.body.providerId
  delete req.body.customerId
  next()
})

app.delete('/bookings/:id', requireAuth, (req, res, next) => {
  const b = findById('bookings', req.params.id)
  if (!b) return res.status(404).json({ error: 'Booking not found' })
  const me = req.user.userId
  // Only the provider can delete a booking.
  if (Number(b.providerId) !== me) {
    return res.status(403).json({ error: 'Only the provider can delete this booking' })
  }
  next()
})

/* ============== Availability ==============
   GET /availability/:providerId?date=YYYY-MM-DD&duration=60
   Returns the provider's working window for that day + slot availability map.
   Auth required (any logged-in user — both customers browsing and providers
   reviewing their own schedule).
*/

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const DEFAULT_WORKING_HOURS = {
  mon: { start: '09:00', end: '18:00' },
  tue: { start: '09:00', end: '18:00' },
  wed: { start: '09:00', end: '18:00' },
  thu: { start: '09:00', end: '18:00' },
  fri: { start: '09:00', end: '18:00' },
}
const MIN_NOTICE_MIN = 60  // can't book within 60 minutes of "now"

/** Convert "HH:MM" to minutes since midnight. */
function hhmmToMin(s) {
  const [h, m] = String(s).split(':').map(Number)
  return h * 60 + m
}
/** Convert minutes to "HH:MM" (24h, padded). */
function minToHHMM(min) {
  const h = String(Math.floor(min / 60) % 24).padStart(2, '0')
  const m = String(min % 60).padStart(2, '0')
  return `${h}:${m}`
}

/**
 * Normalize a user's workingHours to the new per-day format.
 * Old format was {start, end} (single window for all days) — map to mon..fri.
 * Empty/missing object → DEFAULT_WORKING_HOURS.
 */
function normalizeWorkingHours(wh) {
  if (!wh || typeof wh !== 'object') return DEFAULT_WORKING_HOURS
  // Old shape: {start, end} — spread to mon-fri.
  if (typeof wh.start === 'string' && typeof wh.end === 'string') {
    return {
      mon: { start: wh.start, end: wh.end },
      tue: { start: wh.start, end: wh.end },
      wed: { start: wh.start, end: wh.end },
      thu: { start: wh.start, end: wh.end },
      fri: { start: wh.start, end: wh.end },
    }
  }
  // New shape — but guard against a totally empty object (e.g. {} written by a bug
  // or a half-finished form). If the user has no day defined at all, fall back
  // to defaults rather than telling them every day is a day off.
  const hasAnyDay = DAY_KEYS.some(k => wh[k])
  if (!hasAnyDay) return DEFAULT_WORKING_HOURS
  return wh
}

/** Day-of-week key for a YYYY-MM-DD string (local time). */
function dowKeyFromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const jsDow = date.getDay()  // 0=Sun..6=Sat
  // ISO Mon=0..Sun=6
  const idx = jsDow === 0 ? 6 : jsDow - 1
  return DAY_KEYS[idx]
}

app.get('/availability/:providerId', requireAuth, (req, res) => {
  const providerId = Number(req.params.providerId)
  const dateISO = String(req.query.date || '')
  const duration = Number(req.query.duration) || 60

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return res.status(400).json({ error: 'date query param required as YYYY-MM-DD' })
  }

  const provider = findById('users', providerId)
  if (!provider) return res.status(404).json({ error: 'Provider not found' })

  const wh = normalizeWorkingHours(provider.workingHours)
  const dayKey = dowKeyFromISO(dateISO)
  const window = wh[dayKey] || null

  if (!window) {
    // Day off — no slots at all.
    return res.json({ slots: [], workingHours: null })
  }

  const startMin = hhmmToMin(window.start)
  const endMin = hhmmToMin(window.end)

  // Bookings for this provider on this date that block slots.
  const allBookings = router.db.get('bookings').value()
  const blocking = allBookings
    .filter(b => Number(b.providerId) === providerId)
    .filter(b => b.dateISO === dateISO)
    .filter(b => b.status !== 'cancelled')
    .map(b => {
      const s = hhmmToMin(b.time || '00:00')
      const e = b.endTime ? hhmmToMin(b.endTime) : s + (Number(b.durationMin) || 60)
      return [s, e]
    })

  // "Now" cutoff if the requested date is today.
  const now = new Date()
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const cutoffMin = (dateISO === todayISO)
    ? now.getHours() * 60 + now.getMinutes() + MIN_NOTICE_MIN
    : -Infinity

  // Hour-grid slots from start to (end - duration). 60-min step matches the UI.
  const STEP = 60
  const slots = []
  for (let s = startMin; s + duration <= endMin; s += STEP) {
    const e = s + duration
    let available = true
    if (s < cutoffMin) available = false
    else {
      for (const [bs, be] of blocking) {
        if (s < be && bs < e) { available = false; break }
      }
    }
    slots.push({ time: minToHHMM(s), available })
  }

  res.json({ slots, workingHours: window })
})

/* ============== Default json-server router ============== */
// Handles the actual CRUD + persistence after our middlewares call next().
// Also serves /users (json-server-auth already guards write ops on /users).
app.use(router)

app.listen(PORT, () => {
  console.log(`  \\{^_^}/ hi!`)
  console.log(`  Resources`)
  console.log(`  http://localhost:${PORT}/services`)
  console.log(`  http://localhost:${PORT}/bookings`)
  console.log(`  http://localhost:${PORT}/users`)
  console.log(`  http://localhost:${PORT}/availability/:providerId?date=YYYY-MM-DD&duration=60`)
  console.log(``)
  console.log(`  Auth:`)
  console.log(`  POST http://localhost:${PORT}/login`)
  console.log(`  POST http://localhost:${PORT}/register`)
})
