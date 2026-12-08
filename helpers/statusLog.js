// helpers/statusLog.js
var fs = require('fs')
var path = require('path')

var LOG_DIR = path.join(__dirname, '..', 'logs')
var LOG_FILE = path.join(LOG_DIR, 'status.log')
var clients = new Map()

function browserName(ua) {
  ua = ua || ''
  if (/Tizen|SMART-TV|SamsungBrowser/i.test(ua)) return 'Flip(Tizen)'
  if (/Edg\//.test(ua)) return 'Edge'
  if (/Firefox\/|FxiOS/.test(ua)) return 'Firefox'
  if (/Chrome\/|CriOS/.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Unbekannt'
}

function who(req) {
  var ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim()
  return ip + ' ' + browserName(req.headers['user-agent'])
}

function log(level, msg) {
  var line = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }) + ' [' + level + '] ' + msg
  console.log(line)
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true })
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf-8')
  } catch (e) { }
}

function entry(req) {
  var key = who(req)
  var c = clients.get(key)
  if (!c) { c = { files: {}, last: 0, report: null }; clients.set(key, c) }
  c.last = Date.now()
  return c
}

function track(req, what) {
  var c = entry(req)
  c.files[what] = (c.files[what] || 0) + 1
}

function report(req, info) {
  entry(req).report = info
}

function startMinuteReport(getServerState) {
  setInterval(function () {
    var now = Date.now()
    try { log('INFO', 'Server: ' + getServerState()) }
    catch (e) { log('WARN', 'Serverstatus nicht lesbar: ' + e.message) }

    clients.forEach(function (c, key) {
      if (now - c.last > 60 * 60 * 1000) return clients.delete(key)
      var names = Object.keys(c.files)
      if (!names.length) return
      var files = names.map(function (f) { return f + ' x' + c.files[f] }).join(', ')
      var r = c.report
        ? ' | Anzeige: ' + c.report.page + ', Quelle=' + c.report.source +
          ', Datum=' + c.report.dateRow + ', ' + c.report.count + ' Einträge'
        : ''
      log('INFO', 'Client ' + key + ' lädt: ' + files + r)
      c.files = {}
    })
  }, 60 * 1000)
}

module.exports = { log, who, track, report, startMinuteReport }