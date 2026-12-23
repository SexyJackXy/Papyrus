var router = require('express').Router()
var statusLog = require('../helpers/statusLog')

router.post('/client-log', (req, res) => {
  var b = req.body || {}
  var clean = v => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').slice(0, 80)
  statusLog.report(req, {
    page: clean(b.page), source: clean(b.source),
    dateRow: clean(b.dateRow), count: Number(b.count) || 0
  })
  res.json({ success: true })
})

module.exports = router
