var router = require('express').Router()
var path = require('path')
var fs = require('fs')
var { ROOT } = require('../helpers/paths')

router.get('/latest-temporary-schedule', (req, res) => {
  try {
    var dir = path.join(ROOT, 'schedules', 'temporarySchedule')
    var currentFile = path.join(ROOT, 'schedules', 'temporarySchedule', 'current.json')
    if (!fs.existsSync(currentFile)) {
      var fixSchedule = path.join(ROOT, 'schedules', 'dailySchedule')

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

router.post('/save-temporary-schedule', (req, res) => {
  try {
    var { data } = req.body || {}
    if (!Array.isArray(data)) {
      return res
        .status(400)
        .json({ success: false, error: 'data muss ein Array sein' })
    }

    var dir = path.join(ROOT, 'schedules', 'temporarySchedule')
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

router.post('/reset-temporary-schedule', (req, res) => {
  try {
    var dir = path.join(ROOT, 'schedules', 'temporarySchedule')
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

module.exports = router
