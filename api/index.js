// Sammelt alle API-Dateien; wird in server.js unter /api eingehängt
var router = require('express').Router()

router.use(require('./auth'))
router.use(require('./schedule'))
router.use(require('./temporarySchedule'))
router.use(require('./upcomingPlans'))
router.use(require('./settings'))
router.use(require('./orders'))
router.use(require('./clientLog'))

module.exports = router
