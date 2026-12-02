import 'dotenv/config'

import express, { NextFunction, Request, Response } from 'express'
import path from 'path'
import session from 'express-session'
import connectSqlite3 from 'connect-sqlite3'
import { router as apiRouter, UPCOMMING_PLANS_DIR } from './api'

const SQLiteStore = connectSqlite3(session)

const app = express()

const PUBLIC_PATHS = new Set<string>([
  '/',
  '/views/dashboard.html',
  '/views/login.html',
  '/views/alternativPlanes/activityPlan.html',
  '/views/alternativPlanes/temporaryPlan.html',
  '/views/alternativPlanes/futurePlans.html',
  '/views/shiftSchedule.html',
  '/views/catering.html',
  '/views/index.html'
])

function isPublicRequest(req: Request): boolean {
  if (PUBLIC_PATHS.has(req.path)) return true
  // Statische Assets (CSS, Bilder, Client-Scripts) müssen immer ladbar sein,
  // sonst kann die Login-Seite selbst nicht gerendert werden.
  if (
    req.path.startsWith('/styles/') ||
    req.path.startsWith('/img/') ||
    req.path.startsWith('/scripts/') ||
    req.path.startsWith('/upcoming-plans/')
  ) {
    return true
  }
  return false
}

app.use(express.json({ limit: '25mb' })) // PDFs kommen als Base64 → können groß werden

const SESSION_SECRET = process.env.SESSION_SECRET
if (!SESSION_SECRET) {
  console.error('FATAL: SESSION_SECRET ist nicht gesetzt. Server wird nicht gestartet.')
  process.exit(1)
}

app.use(
  session({
    store: new SQLiteStore({ db: 'sessions.db', dir: __dirname }),
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 12
    }
  })
)

const PUBLIC_GET_APIS = new Set<string>([
  '/api/latest-activity-schedule',
  '/api/latest-schedule',
  '/api/latest-temporary-schedule',
  '/api/settings',
  '/api/load-upcoming-plans',
  '/api/yesterday-schedule',
  '/api/import-not-working-persons',
])

const PUBLIC_POST_APIS = new Set<string>([
  '/api/reset-schedule',
  '/api/save-schedule',
  '/api/create-user',
  '/api/export-not-working-person',
  '/api/delete-schedule-entry',
  '/api/save-temporary-schedule'
])

app.use((req: Request, res: Response, next: NextFunction) => {
  if (
    isPublicRequest(req) ||
    req.path.startsWith('/api/login') ||
    (req.method === 'GET' && PUBLIC_GET_APIS.has(req.path)) ||
    (req.method === 'POST' && PUBLIC_POST_APIS.has(req.path))
  ) {
    return next()
  }
  if (req.session && req.session.userId) {
    return next()
  }
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ success: false, error: 'Nicht eingeloggt' })
  }
  return res.redirect('/views/login.html')
})

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.use(express.static(path.join(__dirname, 'public')))
app.use('/upcoming-plans', express.static(UPCOMMING_PLANS_DIR))

app.get('/', (req: Request, res: Response) => {
  if (req.session && req.session.userId) {
    return res.redirect('/views/dashboard.html')
  }
  return res.redirect('/views/dashboard.html')
})

app.use('/api', apiRouter)

const PORT = process.env.PORT || 3000
app.listen(PORT, '127.0.0.1', () =>
  console.log(`Server läuft auf Port ${PORT}`)
)

setInterval(() => {
  try {
  } catch (e) {
    console.error('Hintergrundaufgabe fehlgeschlagen:', e)
  }
}, 60 * 1000)