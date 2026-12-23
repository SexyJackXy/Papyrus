// server.js
require('dotenv').config()

var express = require('express')
var path = require('path')
var fs = require('fs')
var session = require('express-session')
var SQLiteStore = require('connect-sqlite3')(session)
var statusLog = require('./helpers/statusLog')
var { ROOT, UPCOMMING_PLANS_DIR } = require('./helpers/paths')
var { pickPlanFile, getLastLoadedFile } = require('./helpers/planLoader')
var apiRouter = require('./api')

var app = express()
var TRACKED = /^\/(views\/.*\.html|scripts\/[^/]+\.js|styles\/.*\.css|api\/(latest-schedule|yesterday-schedule|latest-temporary-schedule|settings))$/
var PUBLIC_PATHS = new Set([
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

var PUBLIC_GET_APIS = new Set([
  '/api/latest-schedule',
  '/api/latest-temporary-schedule',
  '/api/load-settings',
  '/api/load-upcoming-plans',
  '/api/yesterday-schedule',
  '/api/staff-list'
])

var PUBLIC_POST_APIS = new Set([
  '/api/reset-schedule',
  '/api/save-schedule',
  '/api/export-not-working-person',
  '/api/delete-schedule-entry',
  '/api/save-temporary-schedule',
  '/api/client-log',
  '/api/orders',
  '/api/save-settings'
])

function isPublicRequest(req) {
  if (PUBLIC_PATHS.has(req.path)) return true
  // Statische Assets (CSS, Bilder, Client-Scripts) müssen immer ladbar sein,
  // sonst kann die Login-Seite selbst nicht gerendert werden.
  if (
    req.path.startsWith('/styles/') ||
    req.path.startsWith('/img/') ||
    req.path.startsWith('/scripts/') ||
    req.path.startsWith('/upcoming-plans/') ||
    req.path.startsWith('/globalVariables/')
  ) {
    return true
  }
  return false
}

app.use(express.json({ limit: '25mb' })) // PDFs kommen als Base64 → können groß werden

app.use((req, res, next) => {
  if (req.method === 'GET' && TRACKED.test(req.path)) {
    res.on('finish', () => statusLog.track(req, req.path + ' [' + res.statusCode + ']'))
  }
  next()
})

if (!process.env.SESSION_SECRET) {
  console.error('FATAL: SESSION_SECRET ist nicht gesetzt. Server wird nicht gestartet.')
  process.exit(1)
}

app.use(
  session({
    store: new SQLiteStore({ db: 'sessions.db', dir: ROOT }),
    secret: process.env.SESSION_SECRET,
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

app.use((req, res, next) => {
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

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.use(express.static(path.join(ROOT, 'public'), {
  setHeaders: res => res.set('Cache-Control', 'no-cache') // immer beim Server nachfragen (ETag → 304)
}))
app.use('/upcoming-plans', express.static(UPCOMMING_PLANS_DIR))

app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/views/dashboard.html')
  }
  return res.redirect('/views/dashboard.html')
})

app.use('/api', apiRouter)

var PORT = process.env.PORT || 3000
app.listen(PORT, '127.0.0.1')

function getServerState() {
  var file = path.join(ROOT, 'schedules', 'dailySchedule', 'current.json')
  var info = 'current.json fehlt'
  if (fs.existsSync(file)) {
    var data = JSON.parse(fs.readFileSync(file, 'utf-8'))
    var d = data.find(e => e.role === 'Date')
    info = 'current.json | Date-Zeile: ' + (d ? d.name.trim() : '?') + ' | ' + data.length +
      ' Einträge | geändert ' + fs.statSync(file).mtime.toLocaleTimeString('de-DE')
  }
  var pick = fs.existsSync(UPCOMMING_PLANS_DIR) ? pickPlanFile(new Date()) : null
  var plan = pick ? pick.file + (pick.isToday ? '' : ' (KEIN Plan für heute!)') : 'keiner'
  return info + ' | Plan-PDF heute: ' + plan + ' | zuletzt eingelesen: ' + getLastLoadedFile()
}

statusLog.startMinuteReport(getServerState)
