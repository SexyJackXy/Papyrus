// Plan-PDFs lesen und current.json aktuell halten
var path = require('path')
var fs = require('fs')
var statusLog = require('./statusLog')
var { extractShiftFromPdf } = require('./pdfExtractor')
var { ROOT, UPCOMMING_PLANS_DIR } = require('./paths')

var LAST_LOADED_DAY = null
var LAST_LOADED_FILE = null
var MONATE = "januar,februar,märz,april,mai,juni,juli,august,september,oktober,november,dezember".split(",")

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

  var dir = path.join(ROOT, 'schedules', 'dailySchedule')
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

// erzwingt beim nächsten refreshCheck() ein neues Einlesen
function invalidate() {
  LAST_LOADED_DAY = null
}

function getLastLoadedFile() {
  return LAST_LOADED_FILE
}

module.exports = { dateFromName, pickPlanFile, refreshCheck, invalidate, getLastLoadedFile }
