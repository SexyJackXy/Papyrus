var router = require('express').Router()
var path = require('path')
var fs = require('fs')
var { extractShiftFromPdf } = require('../helpers/pdfExtractor')
var { UPCOMMING_PLANS_DIR } = require('../helpers/paths')
var { dateFromName } = require('../helpers/planLoader')

router.get('/load-upcoming-plans', (req, res) => {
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

router.post('/save-upcoming-plans', async (req, res) => {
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

module.exports = router
