// server.js
require('dotenv').config()

var express = require('express')
var path = require('path')
var fs = require('fs')
var scheduleHelpers = require('./helpers/scheduleHelper.js')
var bcrypt = require('bcrypt')
var session = require('express-session')
var SQLiteStore = require('connect-sqlite3')(session)
var { extractShiftFromPdf } = require('./helpers/pdfExtractor')
var { getUserByUsername, getNamesForUser, createUser, addNameToUser,
  saveOrder, getOrderTotals, getOrdersByPerson } = require('./db')
var statusLog = require('./helpers/statusLog')
var rateLimit = require('express-rate-limit')
var { FieldAlreadyExistsError } = require('pdf-lib')

var app = express()
var LAST_LOADED_DAY = null
var LAST_LOADED_FILE = null
var LAST_SERVED_DATE = null
var LOG_DIR = path.join(__dirname, 'logs')
var LOG_FILE = path.join(LOG_DIR, 'status.log')
var SETTINGS_PATH = path.join(__dirname, 'data', 'settings', 'settings.json')
var MULTI_ROLES = ['Frei', 'Used']
var IGNORE_ROLES = ['Wäsche', 'Getränke', 'ZAW', 'ZSW', 'KFZ', 'Abrufschicht', 'Kantine2', 'Kantine1', 'BvD', 'Schichtführer']
var UPCOMMING_PLANS_DIR = path.join(__dirname, 'data', 'upcomming-plans')
var MONATE = "januar,februar,märz,april,mai,juni,juli,august,september,oktober,november,dezember".split(",")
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

function formatDateGerman(timestamp) {
  var date = new Date(timestamp);
  var monate = [
    "Januar", "Februar", "März", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Dezember"
  ];
  var tag = String(date.getDate()).padStart(2, '0');
  var monat = monate[date.getMonth()];
  var jahr = date.getFullYear();
  return `${tag} ${monat} ${jahr}`;
}

function statusLog(level, msg) {
  var line = new Date().toLocaleString('de-DE') + ' [' + level + '] ' + msg
  console.log(line)
  try {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true })
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf-8')
    if (fs.statSync(LOG_FILE).size > 1024 * 1024) {
      fs.renameSync(LOG_FILE, LOG_FILE + '.1') // eine alte Generation behalten
    }
  } catch (e) {
    // Logging darf den Server nie crashen
  }
}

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

function findMatch(list, item) {
  return MULTI_ROLES.includes(item.role)
    ? list.findIndex(x => x.role === item.role && x.name === item.name)
    : list.findIndex(x => x.role === item.role)
}

function diffSchedule(currentdata, data) {
  var merged = [...currentdata]
  var neu = [], geaendert = [], geloescht = []

  for (var item of data) {
    var idx = findMatch(merged, item)
    if (idx === -1) {
      neu.push(item)
      merged.push(item)
    } else if (JSON.stringify(merged[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: merged[idx], nachher: item })
      merged[idx] = item
    }
  }

  for (var cur of currentdata) {
    if (IGNORE_ROLES.includes(cur.role)) continue
    var nochVorhanden
    if (MULTI_ROLES.includes(cur.role)) {
      nochVorhanden = data.some(item => item.role === cur.role && item.name === cur.name)
    }
    else {
      nochVorhanden = data.some(item => item.role === cur.role)
    }

    if (!nochVorhanden) {
      geloescht.push(cur)
      var i = merged.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) merged.splice(i, 1)
    }
  }

  return { merged, neu, geaendert, geloescht }
}

function checkActivitys(currentdata, data) {
  var curData = [...currentdata]
  var neu = [], geaendert = [], geloescht = []

  var roles = []

  data.forEach(data => {
    roles.push(data.role)
  })

  var curDataRoles = curData.filter(item => roles.includes(item.role));

  for (var item of data) {
    var idx = findMatch(curData, item)
    if (idx === -1) {
      neu.push(item)
      curData.push(item)
    } else if (JSON.stringify(curData[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: curData[idx], nachher: item })
      curData[idx] = item
    }
  }

  for (var cur of curDataRoles) {
    if (!IGNORE_ROLES.includes(cur.role)) continue
    var nochVorhanden = MULTI_ROLES.includes(cur.role)
      ? data.some(item => item.role === cur.role && item.name === cur.name)
      : data.some(item => item.role === cur.role)

    if (!nochVorhanden) {
      geloescht.push(cur)
      var i = curData.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) curData.splice(i, 1) // ✅ korrekt: curData
    }
  }
  return { neu, geaendert, geloescht, curData }
}

function dateFromName(name) {
  var base = name.replace(/\.pdf$/i, '')
  var parts = base.split(/[^0-9a-zA-ZäöüÄÖÜß]+/).filter(Boolean)
  var [d, m, y] = parts

  if (!d || !m || !y) {
    console.warn('Konnte Datum aus Dateiname nicht lesen:', name)
    return new Date(0) // ans Ende der Sortierung schieben, statt zu crashen
  }

  var monthIndex = MONATE.indexOf(m.toLowerCase())
  if (monthIndex === -1) return new Date(0)
  return new Date(y, monthIndex, d)
}

function pickPlanFile(today) {
  var start = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  var plans = fs
    .readdirSync(UPCOMMING_PLANS_DIR)
    .filter(f => f.toLowerCase().endsWith('.pdf'))
    .map(f => ({ file: f, date: dateFromName(f) }))
    .filter(p => p.date.getTime() > 0) // nicht lesbare Dateinamen ignorieren

  var exact = plans.find(p => p.date.getTime() === start.getTime())
  if (exact) return { file: exact.file, isToday: true }

  var past = plans
    .filter(p => p.date <= start)
    .sort((a, b) => b.date - a.date)[0]

  return past ? { file: past.file, isToday: false } : null
}

async function refreshCheck() {
  var dateToDay = formatDateGerman(new Date())

  if (LAST_LOADED_DAY === dateToDay) return

  var pick = pickPlanFile(new Date())
  if (!pick) {
    statusLog.log('WARN', 'Kein passender Plan in ' + UPCOMMING_PLANS_DIR + ' gefunden')
    return
  }
  if (!pick.isToday) {
    statusLog.log('WARN', 'PDF für heute (' + dateToDay + ') fehlt, Fallback auf: ' + pick.file)
  }

  // Gleiche Datei wie beim letzten Mal → nicht neu einlesen
  if (LAST_LOADED_DAY !== null && pick.file === LAST_LOADED_FILE) return

  var dir = path.join(__dirname, 'schedules', 'dailySchedule')
  var currentFile = path.join(dir, 'current.json')
  if (!fs.existsSync(UPCOMMING_PLANS_DIR)) return

  var buffer = fs.readFileSync(path.join(UPCOMMING_PLANS_DIR, pick.file))
  var shiftJson = await extractShiftFromPdf(buffer)

  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(currentFile, JSON.stringify(shiftJson, null, 2), 'utf-8')
  statusLog.log('INFO', 'current.json neu aus "' + pick.file + '" geschrieben (refreshCheck)')

  // Datum aus der "Date"-Zeile des PDFs ziehen (z. B. " 1. November 2026"), Fallback: Dateiname
  var dateEntry = shiftJson.find(e => e.role === 'Date' && e.name)
  var dateMatch = dateEntry && dateEntry.name.match(/(\d{1,2})\.?\s*([A-Za-zäöüÄÖÜß]+)\s*(\d{4})/)
  var pdfMonth = dateMatch ? MONATE.indexOf(dateMatch[2].toLowerCase()) : -1
  var pdfDate = pdfMonth !== -1
    ? new Date(Number(dateMatch[3]), pdfMonth, Number(dateMatch[1]))
    : dateFromName(pick.file)

  LAST_LOADED_DAY = formatDateGerman(pdfDate)   // erst nach erfolgreichem Schreiben setzen
  LAST_LOADED_FILE = pick.file
  statusLog.log('INFO', 'current.json geschrieben aus "' + pick.file)
}

function berlinDate() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) // YYYY-MM-DD
}

function isKantine(req) {
  return !!(req.session && req.session.username &&
    req.session.username.toLowerCase() === 'kantine')
}


var loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 Minuten
  max: 10, // max. 10 Versuche pro IP
  message: { success: false, error: 'Zu viele Login-Versuche, bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false
})

var createUserLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 Minuten
  max: 5, // max. 5 Registrierungen pro IP
  message: { success: false, error: 'Zu viele Registrierungen, bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false
})

var orderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { success: false, error: 'Zu viele Anfragen, bitte kurz warten.' },
  standardHeaders: true,
  legacyHeaders: false
})

app.use(express.json({ limit: '25mb' })) // PDFs kommen als Base64 → können groß werden

var TRACKED = /^\/(views\/.*\.html|scripts\/[^/]+\.js|styles\/.*\.css|api\/(latest-schedule|yesterday-schedule|latest-temporary-schedule|settings))$/
app.use((req, res, next) => {
  if (req.method === 'GET' && TRACKED.test(req.path)) {
    res.on('finish', () => statusLog.track(req, req.path + ' [' + res.statusCode + ']'))
  }
  next()
})

app.post('/api/client-log', (req, res) => {
  var b = req.body || {}
  var clean = v => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').slice(0, 80)
  statusLog.report(req, {
    page: clean(b.page), source: clean(b.source),
    dateRow: clean(b.dateRow), count: Number(b.count) || 0
  })
  res.json({ success: true })
})

if (!process.env.SESSION_SECRET) {
  console.error('FATAL: SESSION_SECRET ist nicht gesetzt. Server wird nicht gestartet.')
  process.exit(1)
}

app.use(
  session({
    store: new SQLiteStore({ db: 'sessions.db', dir: __dirname }),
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

var PUBLIC_GET_APIS = new Set([
  '/api/status',
  '/api/latest-activity-schedule',
  '/api/latest-schedule',
  '/api/latest-temporary-schedule',
  '/api/load-settings',
  '/api/load-upcoming-plans',
  '/api/yesterday-schedule',
  '/api/import-not-working-persons',
    '/api/staff-list',
  '/api/users',
  '/api/me/'
])

var PUBLIC_POST_APIS = new Set([
  '/api/reset-schedule',
  '/api/save-schedule',
  '/api/create-user',
  '/api/export-not-working-person',
  '/api/delete-schedule-entry',
  '/api/save-temporary-schedule',
  '/api/settings',
  '/api/client-log',
  '/api/orders',
  '/api/save-settings',
  '/api/client-log'
])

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
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: res => res.set('Cache-Control', 'no-cache') // immer beim Server nachfragen (ETag → 304)
}))
app.use('/upcoming-plans', express.static(UPCOMMING_PLANS_DIR))

app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/views/dashboard.html')
  }
  return res.redirect('/views/dashboard.html')
})

app.post('/api/login', loginLimiter, async (req, res) => {
  var { username, password } = req.body || {}

  if (!username || !password) {
    return res
      .status(400)
      .json({ success: false, error: 'Benutzername und Passwort erforderlich' })
  }

  var user = getUserByUsername(username)
  if (!user) {
    return res
      .status(401)
      .json({ success: false, error: 'Benutzername oder Passwort falsch' })
  }

  var ok = await bcrypt.compare(password, user.password_hash)
  if (!ok) {
    return res
      .status(401)
      .json({ success: false, error: 'Benutzername oder Passwort falsch' })
  }

  req.session.userId = user.id
  req.session.username = user.username

  res.json({ success: true, redirect: '/views/dashboard.html' })
})

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid')
    res.json({ success: true, redirect: '/views/login.html' })
  })
})

app.get('/api/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ success: false })
  }
  var names = getNamesForUser(req.session.userId)
  res.json({ success: true, username: req.session.username, names })
})

app.post('/api/create-user', createUserLimiter, async (req, res) => {
  try {
    var { username, password, names } = req.body || {}

    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Benutzername, Passwort sind erforderlich' })
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, error: 'Passwort muss mindestens 8 Zeichen lang sein' })
    }
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      return res.status(400).json({ success: false, error: 'Ungültiger Benutzername' })
    }
    if (getUserByUsername(username)) {
      return res.status(409).json({ success: false, error: 'Benutzername existiert bereits' })
    }

    var passwordHash = await bcrypt.hash(password, 12)
    var userId = createUser(username, passwordHash)

    names.forEach(({ firstName, lastName }) => {
      if (firstName && lastName) addNameToUser(userId, firstName, lastName)
    })

    res.json({ success: true, userId })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/users', (req, res) => {
  res.json({ success: true, users: getAllUsersWithNames() })
})

app.post('/api/users/:id/reset-password', async (req, res) => {
  try {
    var { password } = req.body || {}
    if (!password || password.length < 8) {
      return res.status(400).json({ success: false, error: 'Passwort muss mindestens 8 Zeichen lang sein' })
    }
    var hash = await bcrypt.hash(password, 12)
    updatePasswordHash(Number(req.params.id), hash)
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/extract-and-save', async (req, res) => {
  try {
    var { base64 } = req.body
    var buffer = Buffer.from(base64, 'base64')
    var shiftJson = await extractShiftFromPdf(buffer)

    var outputDir = path.join(__dirname, 'schedules', 'dailySchedule')
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir)

    var archiveDir = path.join(outputDir, 'archive')
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir)

    // Aktueller Stand
    fs.writeFileSync(
      path.join(outputDir, 'current.json'),
      JSON.stringify(shiftJson, null, 2),
      'utf-8'
    )

    res.json({ success: true, data: shiftJson })

    LAST_LOADED_DAY = null
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/save-upcoming-plans', async (req, res) => {
  try {
    if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
      fs.mkdirSync(UPCOMMING_PLANS_DIR, { recursive: true })
    }

    var { base, filename } = req.body
    var buffer = Buffer.from(base, 'base64')
    var content = await extractShiftFromPdf(buffer)
    var upcomming_Date;

    content.forEach(({ role, name }) => {
      if (!name) return

      if (role === 'Date') {
        upcomming_Date = name.trimStart().split('.').join("");
        return
      }
    })

    if (!upcomming_Date) {
      return res.status(422).json({ success: false, error: 'Kein Datum in der PDF gefunden' })
    }
    var safeName = upcomming_Date + '.pdf'
    var savePath = path.join(UPCOMMING_PLANS_DIR, safeName)
    fs.writeFileSync(savePath, buffer)

    res.json({ success: true, data: content, filename, savedAs: safeName })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/load-upcoming-plans', (req, res) => {
  if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
    return res.json({ success: true, data: null })
  }

  var files = fs
    .readdirSync(UPCOMMING_PLANS_DIR)
    .filter(f => f.endsWith('.pdf'))
    .sort((a, b) => dateFromName(b) - dateFromName(a))

  if (!files.length) {
    return res.json({ success: true, data: null })
  }

  return res.json({ success: true, data: files })
})

app.post('/api/reset-schedule', (req, res) => {
  try {
    LAST_LOADED_DAY = null
    var dir = path.join(__dirname, 'schedules', 'dailySchedule')
    var notWorkingPeople = path.join(
      __dirname,
      'exportedPersons',
      `exportedPersons.json`
    )
    if (!fs.existsSync(dir)) {
      return res.json({ success: true })
    }

    if (fs.existsSync(notWorkingPeople)) {
      fs.rmSync(notWorkingPeople)
    }

    var archiveDir = path.join(dir, 'archive')
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir)

    var files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    var stamp = Date.now()

    files.forEach(f => {
      fs.renameSync(path.join(dir, f), path.join(archiveDir, `${stamp}_${f}`))
    })

    res.json({ success: true, archived: files.length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/save-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(__dirname, 'schedules', 'dailySchedule')
    var currentFile = path.join(dir, 'current.json')

    var merged = data
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir)
    } else if (fs.existsSync(currentFile)) {
      var currentdata = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
      merged = diffSchedule(currentdata, data).merged
    }

    fs.writeFileSync(currentFile, JSON.stringify(merged, null, 2), 'utf-8')
    statusLog.log('WARN', 'current.json überschrieben von save-schedule | Client: ' + statusLog.who(req))
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/save-activity-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(__dirname, 'schedules', 'dailySchedule')
    var currentFile = path.join(dir, 'current.json')

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir)
      fs.writeFileSync(currentFile, JSON.stringify(data, null, 2), 'utf-8')
      return res.json({ success: true }) // ✅ ergänzt
    }

    var currentdata = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
    var newData = checkActivitys(currentdata, data).curData
    fs.writeFileSync(currentFile, JSON.stringify(newData, null, 2), 'utf-8')
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/delete-schedule-entry', (req, res) => {
  try {
    var { department, name } = req.body || {}
    var dir = path.join(__dirname, 'exportedPersons')
    var currentFile = path.join(dir, 'exportedPersons.json')

    if (!fs.existsSync(currentFile)) {
      return res.json({ success: true })
    }

    var currentData = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
    var filtered = currentData.filter(item => !(item.department === department && item.name === name))

    fs.writeFileSync(currentFile, JSON.stringify(filtered, null, 2), 'utf-8')
    res.json({ success: true, removed: currentData.length !== filtered.length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/reset-temporary-schedule', (req, res) => {
  try {
    var dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)

    var archiveDir = path.join(dir, 'archive')
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir)

    var files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    var stamp = Date.now()

    files.forEach(f => {
      fs.renameSync(path.join(dir, f), path.join(archiveDir, `${stamp}_${f}`))
    })

    res.json({ success: true, archived: files.length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/save-temporary-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res
        .status(400)
        .json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)

    fs.writeFileSync(
      path.join(dir, 'current.json'),
      JSON.stringify(data, null, 2),
      'utf-8'
    )

    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/latest-schedule', async (req, res) => {
  try {
    await refreshCheck()
    var dir = path.join(__dirname, 'schedules', 'dailySchedule')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)

    var files = fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        var full = path.join(dir, f)
        return { name: f, mtime: fs.statSync(full).mtimeMs }
      })

    if (!files.length) {
      return res.json({ success: true, data: null })
    }

    var latest = files[0]
    var data = JSON.parse(
      fs.readFileSync(path.join(dir, latest.name), 'utf-8')
    )

    var servedDate = (data.find(e => e.role === 'Date') || {}).name
    servedDate = servedDate ? servedDate.trim() : 'keine Date-Zeile'
    if (servedDate !== LAST_SERVED_DATE) {
      statusLog.log('INFO', 'Ausgeliefert wird jetzt: ' + latest.name + ' | Date-Zeile: ' + servedDate)
      LAST_SERVED_DATE = servedDate
    }

    res.json({ success: true, fileName: latest.name, data })
  } catch (err) {
    statusLog.log('ERROR', '/api/latest-schedule: ' + err.message)
    res.status(500).json({ success: false, error: err.message })
  }
})

var YESTERDAY_CACHE = { file: null, data: null }

app.get('/api/yesterday-schedule', async (req, res) => {
  try {
    if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
      return res.json({ success: true, data: null })
    }

    var now = new Date()
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)

    var match = fs
      .readdirSync(UPCOMMING_PLANS_DIR)
      .filter(f => f.toLowerCase().endsWith('.pdf'))
      .find(f => dateFromName(f).getTime() === yesterday.getTime())

    if (!match) {
      return res.json({ success: true, data: null })
    }

    if (YESTERDAY_CACHE.file !== match) {
      var buffer = fs.readFileSync(path.join(UPCOMMING_PLANS_DIR, match))
      YESTERDAY_CACHE = { file: match, data: await extractShiftFromPdf(buffer) }
    }

    res.json({ success: true, fileName: match, data: YESTERDAY_CACHE.data })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/latest-temporary-schedule', (req, res) => {
  try {
    var dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    var currentFile = path.join(__dirname, 'schedules', 'temporarySchedule', 'current.json')
    if (!fs.existsSync(currentFile)) {
      var fixSchedule = path.join(__dirname, 'schedules', 'dailySchedule')

      if (!fs.existsSync(fixSchedule)) fs.mkdirSync(fixSchedule)
      else {
        var files = fs
          .readdirSync(fixSchedule)
          .filter(f => f.endsWith('.json'))
          .map(f => {
            var full = path.join(fixSchedule)
            return { name: f, mtime: fs.statSync(full).mtimeMs }
          })
          .sort((a, b) => b.mtime - a.mtime)

        if (!files.length) {
          return res.json({ success: true, data: null })
        }

        var fixedLatest = files[0]
        var fixedData = JSON.parse(
          fs.readFileSync(path.join(fixSchedule, fixedLatest.name), 'utf-8')
        )

        return res.json({ success: true, fileName: fixedLatest.name, fixedData })
      }

    }

    var files = fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        var full = path.join(dir, f)
        return { name: f, mtime: fs.statSync(full).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)

    if (!files.length) {
      return res.json({ success: true, data: null })
    }

    var latest = files[0]
    var data = JSON.parse(
      fs.readFileSync(path.join(dir, latest.name), 'utf-8')
    )

    res.json({ success: true, fileName: latest.name, data })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.post('/api/save-settings', (req, res) => {
  try {
    // Den Ordner anlegen, nicht die Datei selbst
    fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true })

    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(req.body, null, 2), 'utf-8')
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/load-settings', (req, res) => {
  if (!fs.existsSync(SETTINGS_PATH)) return res.json({})
  res.json(JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8')))
})

app.post('/api/export-not-working-person', (req, res) => {
  try {
    var outputDir = path.join(__dirname, 'exportedPersons')
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir)

    var filePath = path.join(outputDir, 'exportedPersons.json')
    var json = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      : []
    json.push(req.body)
    fs.writeFileSync(filePath, JSON.stringify(json, null, 2), 'utf-8')

    res.json({ success: true, filePath })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

app.get('/api/import-not-working-persons', (req, res) => {
  var filePath = path.join(
    __dirname,
    'exportedPersons',
    'exportedPersons.json'
  )

  fs.readFile(filePath, 'utf-8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') return res.json([])
      return res.status(500).json({ success: false, error: 'Lesefehler' })
    }

    res.json(JSON.parse(data))
  })
})

app.get('/api/status', (req, res) => {
  var now = new Date()
  var plansExist = fs.existsSync(UPCOMMING_PLANS_DIR)
  var pick = null
  try { pick = plansExist ? pickPlanFile(now) : null } catch (e) { }

  var currentPath = path.join(__dirname, 'schedules', 'dailySchedule', 'current.json')
  var currentJson = { exists: false }
  try {
    var cur = JSON.parse(fs.readFileSync(currentPath, 'utf-8'))
    var d = cur.find(e => e.role === 'Date')
    currentJson = {
      exists: true,
      dateLine: d && d.name ? d.name.trim() : null,
      entries: cur.length,
      modified: fs.statSync(currentPath).mtime
    }
  } catch (e) { }

  res.json({
    serverTime: now.toString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    uptimeMinutes: Math.round(process.uptime() / 60),
    today: formatDateGerman(now),
    plansDirExists: plansExist,
    pdfCount: plansExist
      ? fs.readdirSync(UPCOMMING_PLANS_DIR).filter(f => f.toLowerCase().endsWith('.pdf')).length
      : 0,
    plannedFile: pick ? pick.file : null,
    plannedIsToday: pick ? pick.isToday : null,
    lastLoadedDay: LAST_LOADED_DAY,
    lastLoadedFile: LAST_LOADED_FILE,
    currentJson
  })
})

app.post('/api/orders', orderLimiter, (req, res) => {
  try {
    var { person, items } = req.body || {}
    person = String(person || '').trim()

    if (!person || person.length > 80 || !Array.isArray(items) || items.length > 50) {
      return res.status(400).json({ success: false, error: 'Ungültige Bestellung' })
    }

    var clean = []
    for (var it of items) {
      var article = String((it && it.article) || '').trim()
      var quantity = Number(it && it.quantity)
      if (!article || article.length > 60 || !Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
        return res.status(400).json({ success: false, error: 'Ungültiger Artikel oder Menge' })
      }
      if (quantity > 0) clean.push({ article, quantity })
    }

    saveOrder(berlinDate(), person, clean) // Datum bestimmt der Server, nicht der Client
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: 'Speichern fehlgeschlagen' })
  }
})

app.get('/api/orders/summary', (req, res) => {
  if (!isKantine(req)) {
    return res.status(403).json({ success: false, error: 'Keine Berechtigung' })
  }
  var date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : berlinDate()
  var totals = getOrderTotals(date)

  res.json({
    success: true,
    date,
    totalItems: totals.reduce((sum, t) => sum + t.total, 0),
    totals,
    orders: getOrdersByPerson(date)
  })
})

app.get('/api/staff-list', (req, res) => {
  try {
    var file = path.join(__dirname, 'globalVariables', 'staffList.json')
    if (!fs.existsSync(file)) return res.json([])
    var data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    res.json(data)
  } catch (e) {
    console.error('staffList.json konnte nicht gelesen werden:', e)
    res.status(500).json({ success: false, error: 'Personalliste nicht lesbar' })
  }
})

var PORT = process.env.PORT || 3000
app.listen(PORT, '127.0.0.1', () => {
  var plansExist = fs.existsSync(UPCOMMING_PLANS_DIR)
  var pdfCount = plansExist
    ? fs.readdirSync(UPCOMMING_PLANS_DIR).filter(f => f.toLowerCase().endsWith('.pdf')).length
    : 0
  var pick = plansExist ? pickPlanFile(new Date()) : null
  // statusLog('INFO', 'Server gestartet auf Port ' + PORT +
  //   ' | Node ' + process.version +
  //   ' | Zeitzone ' + Intl.DateTimeFormat().resolvedOptions().timeZone +
  //   ' | PDFs: ' + pdfCount +
  //   ' | Plan für heute: ' + (pick ? pick.file + (pick.isToday ? '' : ' (FALLBACK, heute fehlt)') : 'KEINER'))
})

function getServerState() {
  var file = path.join(__dirname, 'schedules', 'dailySchedule', 'current.json')
  var info = 'current.json fehlt'
  if (fs.existsSync(file)) {
    var data = JSON.parse(fs.readFileSync(file, 'utf-8'))
    var d = data.find(e => e.role === 'Date')
    info = 'current.json | Date-Zeile: ' + (d ? d.name.trim() : '?') + ' | ' + data.length +
      ' Einträge | geändert ' + fs.statSync(file).mtime.toLocaleTimeString('de-DE')
  }
  var pick = fs.existsSync(UPCOMMING_PLANS_DIR) ? pickPlanFile(new Date()) : null
  var plan = pick ? pick.file + (pick.isToday ? '' : ' (KEIN Plan für heute!)') : 'keiner'
  return info + ' | Plan-PDF heute: ' + plan + ' | zuletzt eingelesen: ' + LAST_LOADED_FILE
}

statusLog.startMinuteReport(getServerState)
