var router = require('express').Router()
var path = require('path')
var fs = require('fs')
var rateLimit = require('express-rate-limit')
var { saveOrder, getOrderTotals, getOrdersByPerson } = require('../db')
var { sendOrderMail } = require('../helpers/mail')
var { ROOT } = require('../helpers/paths')

function berlinDate() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) // YYYY-MM-DD
}

function isKantine(req) {
  return !!(req.session && req.session.username &&
    req.session.username.toLowerCase() === 'kantine')
}

var orderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { success: false, error: 'Zu viele Anfragen, bitte kurz warten.' },
  standardHeaders: true,
  legacyHeaders: false
})

router.post('/orders', orderLimiter, (req, res) => {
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

    if (clean.length > 0) {
      sendOrderMail(person, clean)
        .catch(e => console.error('Mailversand fehlgeschlagen:', e.message))
    }
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: 'Speichern fehlgeschlagen' })
  }
})

router.get('/orders/summary', (req, res) => {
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

router.get('/staff-list', (req, res) => {
  try {
    var file = path.join(ROOT, 'globalVariables', 'staffList.json')
    if (!fs.existsSync(file)) return res.json([])
    var data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    res.json(data)
  } catch (e) {
    console.error('staffList.json konnte nicht gelesen werden:', e)
    res.status(500).json({ success: false, error: 'Personalliste nicht lesbar' })
  }
})

module.exports = router
