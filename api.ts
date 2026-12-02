// api.ts
import express, { Response } from 'express'
import path from 'path'
import fs from 'fs'
import bcrypt from 'bcrypt'
import rateLimit from 'express-rate-limit'
import 'express-session'
import { extractShiftFromPdf } from './public/scripts/pdfExtractor'
import { getUserByUsername, getNamesForUser, createUser, addNameToUser } from './db'

// Session-Felder, die beim Login gesetzt werden (gilt projektweit, auch für server.ts)
declare module 'express-session' {
  interface SessionData {
    userId: number
    username: string
  }
}

const router = express.Router()

// ---- Typen ----------------------------------------------------------------

/** Ein Eintrag im Tagesplan (siehe schedules/dailySchedule/current.json). */
interface ShiftEntry {
  role: string
  name: string
  present?: string
}

interface ShiftChange {
  vorher: ShiftEntry
  nachher: ShiftEntry
}

interface ScheduleDiff {
  merged: ShiftEntry[]
  neu: ShiftEntry[]
  geaendert: ShiftChange[]
  geloescht: ShiftEntry[]
}

interface ActivityDiff {
  neu: ShiftEntry[]
  geaendert: ShiftChange[]
  geloescht: ShiftEntry[]
  curData: ShiftEntry[]
}

interface PlanPick {
  file: string
  isToday: boolean
}

/** Eintrag in exportedPersons.json – Struktur kommt vom Client. */
interface ExportedPerson {
  department?: string
  name?: string
  [key: string]: unknown
}

// ---- Hilfsfunktionen ------------------------------------------------------

function sendError(res: Response, err: unknown): void {
  console.error(err)
  res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) })
}

/** pdfExtractor.js ist JS und liefert object[] – hier auf ShiftEntry[] festgelegt. */
async function extractShift(buffer: Buffer): Promise<ShiftEntry[]> {
  return (await extractShiftFromPdf(buffer)) as ShiftEntry[]
}

// ---- Zustand & Konstanten -------------------------------------------------

let LAST_LOADED_DAY: string | null = null
let LAST_LOADED_FILE: string | null = null
const SETTINGS_PATH = path.join(__dirname, 'public', 'globalVariables', 'settings.json')
const MULTI_ROLES = ['Frei', 'Used']
const IGNORE_ROLES = ['Wäsche', 'Getränke', 'ZAW', 'ZSW', 'KFZ', 'Abrufschicht', 'Kantine2', 'Kantine1', 'BvD', 'Schichtführer']
const UPCOMMING_PLANS_DIR = path.join(__dirname, 'data', 'upcomming-plans')
const MONATE = "januar,februar,märz,april,mai,juni,juli,august,september,oktober,november,dezember".split(",")
let YESTERDAY_CACHE: { file: string | null; data: ShiftEntry[] | null } = { file: null, data: null }

function formatDateGerman(timestamp: Date | number | string): string {
  const date = new Date(timestamp);
  const monate = [
    "Januar", "Februar", "März", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Dezember"
  ];
  const tag = String(date.getDate()).padStart(2, '0');
  const monat = monate[date.getMonth()];
  const jahr = date.getFullYear();
  return `${tag} ${monat} ${jahr}`;
}

function findMatch(list: ShiftEntry[], item: ShiftEntry): number {
  return MULTI_ROLES.includes(item.role)
    ? list.findIndex(x => x.role === item.role && x.name === item.name)
    : list.findIndex(x => x.role === item.role)
}

function diffSchedule(currentdata: ShiftEntry[], data: ShiftEntry[]): ScheduleDiff {
  const merged = [...currentdata]
  const neu: ShiftEntry[] = [], geaendert: ShiftChange[] = [], geloescht: ShiftEntry[] = []

  for (const item of data) {
    const idx = findMatch(merged, item)
    if (idx === -1) {
      neu.push(item)
      merged.push(item)
    } else if (JSON.stringify(merged[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: merged[idx], nachher: item })
      merged[idx] = item
    }
  }

  for (const cur of currentdata) {
    if (IGNORE_ROLES.includes(cur.role)) continue
    let nochVorhanden: boolean
    if (MULTI_ROLES.includes(cur.role)) {
      nochVorhanden = data.some(item => item.role === cur.role && item.name === cur.name)
    }
    else {
      nochVorhanden = data.some(item => item.role === cur.role)
    }

    if (!nochVorhanden) {
      geloescht.push(cur)
      const i = merged.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) merged.splice(i, 1)
    }
  }

  return { merged, neu, geaendert, geloescht }
}

function checkActivitys(currentdata: ShiftEntry[], data: ShiftEntry[]): ActivityDiff {
  const curData = [...currentdata]
  const neu: ShiftEntry[] = [], geaendert: ShiftChange[] = [], geloescht: ShiftEntry[] = []

  const roles: string[] = []

  data.forEach(data => {
    roles.push(data.role)
  })

  const curDataRoles = curData.filter(item => roles.includes(item.role));

  for (const item of data) {
    const idx = findMatch(curData, item)
    if (idx === -1) {
      neu.push(item)
      curData.push(item)
    } else if (JSON.stringify(curData[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: curData[idx], nachher: item })
      curData[idx] = item
    }
  }

  for (const cur of curDataRoles) {
    if (!IGNORE_ROLES.includes(cur.role)) continue
    const nochVorhanden = MULTI_ROLES.includes(cur.role)
      ? data.some(item => item.role === cur.role && item.name === cur.name)
      : data.some(item => item.role === cur.role)

    if (!nochVorhanden) {
      geloescht.push(cur)
      const i = curData.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) curData.splice(i, 1) // ✅ korrekt: curData
    }
  }

  return { neu, geaendert, geloescht, curData }
}

function dateFromName(name: string): Date {
  const base = name.replace(/\.pdf$/i, '')
  const parts = base.split(/[^0-9a-zA-ZäöüÄÖÜß]+/).filter(Boolean)
  const [d, m, y] = parts

  if (!d || !m || !y) {
    console.warn('Konnte Datum aus Dateiname nicht lesen:', name)
    return new Date(0) // ans Ende der Sortierung schieben, statt zu crashen
  }

  const monthIndex = MONATE.indexOf(m.toLowerCase())
  if (monthIndex === -1) return new Date(0)
  return new Date(Number(y), monthIndex, Number(d))
}

function pickPlanFile(today: Date): PlanPick | null {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  const plans = fs
    .readdirSync(UPCOMMING_PLANS_DIR)
    .filter(f => f.toLowerCase().endsWith('.pdf'))
    .map(f => ({ file: f, date: dateFromName(f) }))
    .filter(p => p.date.getTime() > 0) // nicht lesbare Dateinamen ignorieren

  const exact = plans.find(p => p.date.getTime() === start.getTime())
  if (exact) return { file: exact.file, isToday: true }

  const past = plans
    .filter(p => p.date <= start)
    .sort((a, b) => b.date.getTime() - a.date.getTime())[0]

  return past ? { file: past.file, isToday: false } : null
}

async function refreshCheck(): Promise<void> {
  const dateToDay = formatDateGerman(new Date())

  console.log('refreshCheck läuft', new Date().toLocaleTimeString(), '| zuletzt geladen:', LAST_LOADED_DAY, "Heute haben wir den", dateToDay, LAST_LOADED_FILE)

  if (LAST_LOADED_DAY === dateToDay) return

  const pick = pickPlanFile(new Date())
  if (!pick) return

  // Gleiche Datei wie beim letzten Mal → nicht neu einlesen
  if (LAST_LOADED_DAY !== null && pick.file === LAST_LOADED_FILE) return



  const dir = path.join(__dirname, 'schedules', 'dailySchedule')
  const currentFile = path.join(dir, 'current.json')
  if (!fs.existsSync(UPCOMMING_PLANS_DIR)) return

  const buffer = fs.readFileSync(path.join(UPCOMMING_PLANS_DIR, pick.file))
  const shiftJson = await extractShift(buffer)

  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(currentFile, JSON.stringify(shiftJson, null, 2), 'utf-8')

  // Datum aus der "Date"-Zeile des PDFs ziehen (z. B. " 1. November 2026"), Fallback: Dateiname
  const dateEntry = shiftJson.find(e => e.role === 'Date' && e.name)
  const dateMatch = dateEntry && dateEntry.name.match(/(\d{1,2})\.?\s*([A-Za-zäöüÄÖÜß]+)\s*(\d{4})/)
  const pdfMonth = dateMatch ? MONATE.indexOf(dateMatch[2].toLowerCase()) : -1
  const pdfDate = dateMatch && pdfMonth !== -1
    ? new Date(Number(dateMatch[3]), pdfMonth, Number(dateMatch[1]))
    : dateFromName(pick.file)

  LAST_LOADED_DAY = formatDateGerman(pdfDate)   // erst nach erfolgreichem Schreiben setzen
  LAST_LOADED_FILE = pick.file
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 Minuten
  max: 10, // max. 10 Versuche pro IP
  message: { success: false, error: 'Zu viele Login-Versuche, bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false
})

const createUserLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 Minuten
  max: 5, // max. 5 Registrierungen pro IP
  message: { success: false, error: 'Zu viele Registrierungen, bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false
})

router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = (req.body || {}) as { username?: string; password?: string }

  if (!username || !password) {
    return res
      .status(400)
      .json({ success: false, error: 'Benutzername und Passwort erforderlich' })
  }

  const user = getUserByUsername(username)
  if (!user) {
    return res
      .status(401)
      .json({ success: false, error: 'Benutzername oder Passwort falsch' })
  }

  const ok = await bcrypt.compare(password, user.password_hash)
  if (!ok) {
    return res
      .status(401)
      .json({ success: false, error: 'Benutzername oder Passwort falsch' })
  }

  req.session.userId = user.id
  req.session.username = user.username

  res.json({ success: true, redirect: '/views/dashboard.html' })
})

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid')
    res.json({ success: true, redirect: '/views/login.html' })
  })
})

router.get('/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ success: false })
  }
  const names = getNamesForUser(req.session.userId)
  res.json({ success: true, username: req.session.username, names })
})

router.post('/create-user', createUserLimiter, async (req, res) => {
  try {
    const { username, password, names } = (req.body || {}) as {
      username?: string
      password?: string
      names: { firstName?: string; lastName?: string }[]
    }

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

    const passwordHash = await bcrypt.hash(password, 12)
    const userId = createUser(username, passwordHash)

    names.forEach(({ firstName, lastName }) => {
      if (firstName && lastName) addNameToUser(userId, firstName, lastName)
    })

    res.json({ success: true, userId })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/extract-and-save', async (req, res) => {
  try {
    const { base64 } = req.body as { base64: string }
    const buffer = Buffer.from(base64, 'base64')
    const shiftJson = await extractShift(buffer)

    const outputDir = path.join(__dirname, 'schedules', 'dailySchedule')
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir)

    const archiveDir = path.join(outputDir, 'archive')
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
    sendError(res, err)
  }
})

router.post('/save-upcoming-plans', async (req, res) => {
  try {
    if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
      fs.mkdirSync(UPCOMMING_PLANS_DIR, { recursive: true })
    }

    const { base, filename } = req.body as { base: string; filename: string }
    const buffer = Buffer.from(base, 'base64')
    const content = await extractShift(buffer)
    let upcomming_Date: string | undefined

    content.forEach(({ role, name }) => {
      if (!name) return

      if (role === 'Date') {
        upcomming_Date = name.trimStart().split('.').join("");
        return
      }
    })

    const safeName = `${upcomming_Date}.pdf`
    const savePath = path.join(UPCOMMING_PLANS_DIR, safeName)
    fs.writeFileSync(savePath, buffer)

    res.json({ success: true, data: content, filename, savedAs: safeName })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/load-upcoming-plans', (req, res) => {
  if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
    return res.json({ success: true, data: null })
  }

  const files = fs
    .readdirSync(UPCOMMING_PLANS_DIR)
    .filter(f => f.endsWith('.pdf'))
    .sort((a, b) => dateFromName(b).getTime() - dateFromName(a).getTime())

  if (!files.length) {
    return res.json({ success: true, data: null })
  }

  return res.json({ success: true, data: files })
})

router.post('/reset-schedule', (req, res) => {
  try {
    LAST_LOADED_DAY = null
    const dir = path.join(__dirname, 'schedules', 'dailySchedule')
    const notWorkingPeople = path.join(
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

    const archiveDir = path.join(dir, 'archive')
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir)

    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    const stamp = Date.now()

    files.forEach(f => {
      fs.renameSync(path.join(dir, f), path.join(archiveDir, `${stamp}_${f}`))
    })

    res.json({ success: true, archived: files.length })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/save-schedule', (req, res) => {
  try {
    const { data } = (req.body || {}) as { data?: unknown }
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    const dir = path.join(__dirname, 'schedules', 'dailySchedule')
    const currentFile = path.join(dir, 'current.json')

    let merged: ShiftEntry[] = data
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir)
    } else if (fs.existsSync(currentFile)) {
      const currentdata = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
      merged = diffSchedule(currentdata, data).merged
    }

    fs.writeFileSync(currentFile, JSON.stringify(merged, null, 2), 'utf-8')
    res.json({ success: true })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/save-activity-schedule', (req, res) => {
  try {
    const { data } = (req.body || {}) as { data?: unknown }
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    const dir = path.join(__dirname, 'schedules', 'dailySchedule')
    const currentFile = path.join(dir, 'current.json')

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir)
      fs.writeFileSync(currentFile, JSON.stringify(data, null, 2), 'utf-8')
      return res.json({ success: true }) // ✅ ergänzt
    }

    const currentdata = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
    const newData = checkActivitys(currentdata, data).curData
    fs.writeFileSync(currentFile, JSON.stringify(newData, null, 2), 'utf-8')
    res.json({ success: true })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/delete-schedule-entry', (req, res) => {
  try {
    const { department, name } = (req.body || {}) as { department?: string; name?: string }
    const dir = path.join(__dirname, 'exportedPersons')
    const currentFile = path.join(dir, 'exportedPersons.json')

    if (!fs.existsSync(currentFile)) {
      return res.json({ success: true })
    }

    const currentData: ExportedPerson[] = JSON.parse(fs.readFileSync(currentFile, 'utf-8'))
    const filtered = currentData.filter(item => !(item.department === department && item.name === name))

    fs.writeFileSync(currentFile, JSON.stringify(filtered, null, 2), 'utf-8')
    res.json({ success: true, removed: currentData.length !== filtered.length })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/reset-temporary-schedule', (req, res) => {
  try {
    const dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    if (!fs.existsSync(dir)) {
      return res.json({ success: true })
    }

    const archiveDir = path.join(dir, 'archive')
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir)

    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    const stamp = Date.now()

    files.forEach(f => {
      fs.renameSync(path.join(dir, f), path.join(archiveDir, `${stamp}_${f}`))
    })

    res.json({ success: true, archived: files.length })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/save-temporary-schedule', (req, res) => {
  try {
    const { data } = (req.body || {}) as { data?: unknown }
    if (!Array.isArray(data)) {
      return res
        .status(400)
        .json({ success: false, error: 'data muss ein Array sein' })
    }

    const dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)

    fs.writeFileSync(
      path.join(dir, 'current.json'),
      JSON.stringify(data, null, 2),
      'utf-8'
    )

    res.json({ success: true })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/latest-schedule', async (req, res) => {
  try {
    await refreshCheck()
    const dir = path.join(__dirname, 'schedules', 'dailySchedule')
    if (!fs.existsSync(dir)) {
      return res.json({ success: true, data: null })
    }

    const files = fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        const full = path.join(dir, f)
        return { name: f, mtime: fs.statSync(full).mtimeMs }
      })

    if (!files.length) {
      return res.json({ success: true, data: null })
    }

    const latest = files[0]
    const data = JSON.parse(
      fs.readFileSync(path.join(dir, latest.name), 'utf-8')
    )

    res.json({ success: true, fileName: latest.name, data })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/yesterday-schedule', async (req, res) => {
  try {
    if (!fs.existsSync(UPCOMMING_PLANS_DIR)) {
      return res.json({ success: true, data: null })
    }

    const now = new Date()
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)

    const match = fs
      .readdirSync(UPCOMMING_PLANS_DIR)
      .filter(f => f.toLowerCase().endsWith('.pdf'))
      .find(f => dateFromName(f).getTime() === yesterday.getTime())

    if (!match) {
      return res.json({ success: true, data: null })
    }

    if (YESTERDAY_CACHE.file !== match) {
      const buffer = fs.readFileSync(path.join(UPCOMMING_PLANS_DIR, match))
      YESTERDAY_CACHE = { file: match, data: await extractShift(buffer) }
    }

    res.json({ success: true, fileName: match, data: YESTERDAY_CACHE.data })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/latest-temporary-schedule', (req, res) => {
  try {
    const dir = path.join(__dirname, 'schedules', 'temporarySchedule')
    const currentFile = path.join(__dirname, 'schedules', 'temporarySchedule', 'current.json')
    if (!fs.existsSync(currentFile)) {
      const fixSchedule = path.join(__dirname, 'schedules', 'dailySchedule')

      if (!fs.existsSync(fixSchedule)) {
        console.warn('There is now File odr directory "', fixSchedule, '"')
        return res.json({ success: true, data: null })
      }
      else {
        const files = fs
          .readdirSync(fixSchedule)
          .filter(f => f.endsWith('.json'))
          .map(f => {
            const full = path.join(fixSchedule)
            return { name: f, mtime: fs.statSync(full).mtimeMs }
          })
          .sort((a, b) => b.mtime - a.mtime)

        if (!files.length) {
          return res.json({ success: true, data: null })
        }

        const fixedLatest = files[0]
        const fixedData = JSON.parse(
          fs.readFileSync(path.join(fixSchedule, fixedLatest.name), 'utf-8')
        )

        return res.json({ success: true, fileName: fixedLatest.name, fixedData })
      }

    }

    const files = fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        const full = path.join(dir, f)
        return { name: f, mtime: fs.statSync(full).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)

    if (!files.length) {
      return res.json({ success: true, data: null })
    }

    const latest = files[0]
    const data = JSON.parse(
      fs.readFileSync(path.join(dir, latest.name), 'utf-8')
    )

    res.json({ success: true, fileName: latest.name, data })
  } catch (err) {
    sendError(res, err)
  }
})

router.post('/settings', (req, res) => {
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(req.body, null, 2), 'utf-8')
    res.json({ success: true })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/settings', (req, res) => {
  if (!fs.existsSync(SETTINGS_PATH)) return res.json({})
  res.json(JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8')))
})

router.post('/export-not-working-person', (req, res) => {
  try {
    const outputDir = path.join(__dirname, 'exportedPersons')
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir)

    const filePath = path.join(outputDir, 'exportedPersons.json')
    const json: ExportedPerson[] = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      : []
    json.push(req.body)
    fs.writeFileSync(filePath, JSON.stringify(json, null, 2), 'utf-8')

    res.json({ success: true, filePath })
  } catch (err) {
    sendError(res, err)
  }
})

router.get('/import-not-working-persons', (req, res) => {
  const filePath = path.join(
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

export { router, UPCOMMING_PLANS_DIR }