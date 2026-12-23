var router = require('express').Router()
var path = require('path')
var fs = require('fs')
var statusLog = require('../helpers/statusLog')
var { extractShiftFromPdf } = require('../helpers/pdfExtractor')
var { ROOT, UPCOMMING_PLANS_DIR } = require('../helpers/paths')
var { dateFromName, refreshCheck, invalidate } = require('../helpers/planLoader')
var { diffSchedule, checkActivitys } = require('../helpers/scheduleDiff')

var LAST_SERVED_DATE = null
var YESTERDAY_CACHE = { file: null, data: null }

router.get('/latest-schedule', async (req, res) => {
  try {
    await refreshCheck()
    var dir = path.join(ROOT, 'schedules', 'dailySchedule')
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

router.get('/yesterday-schedule', async (req, res) => {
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

router.post('/extract-and-save', async (req, res) => {
  try {
    var { base64 } = req.body
    var buffer = Buffer.from(base64, 'base64')
    var shiftJson = await extractShiftFromPdf(buffer)

    var outputDir = path.join(ROOT, 'schedules', 'dailySchedule')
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

    invalidate()
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
})

router.post('/save-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(ROOT, 'schedules', 'dailySchedule')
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

router.post('/save-activity-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(ROOT, 'schedules', 'dailySchedule')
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

router.post('/reset-schedule', (req, res) => {
  try {
    invalidate()
    var dir = path.join(ROOT, 'schedules', 'dailySchedule')
    var notWorkingPeople = path.join(
      ROOT,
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

router.post('/delete-schedule-entry', (req, res) => {
  try {
    var { department, name } = req.body || {}
    var dir = path.join(ROOT, 'exportedPersons')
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

router.post('/export-not-working-person', (req, res) => {
  try {
    var outputDir = path.join(ROOT, 'schedules','dailySchedule')
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir)

    var filePath = path.join(outputDir, 'current.json')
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

module.exports = router
