var router = require('express').Router()
var path = require('path')
var fs = require('fs')
var { SETTINGS_PATH } = require('../helpers/paths')

router.get('/load-settings', (req, res) => {
  if (!fs.existsSync(SETTINGS_PATH)) return res.json({})
  res.json(JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8')))
})

router.post('/save-settings', (req, res) => {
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

module.exports = router
