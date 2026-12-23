var router = require('express').Router()
var bcrypt = require('bcrypt')
var rateLimit = require('express-rate-limit')
var { getUserByUsername, getNamesForUser } = require('../db')

var loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 Minuten
  max: 10, // max. 10 Versuche pro IP
  message: { success: false, error: 'Zu viele Login-Versuche, bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false
})

router.post('/login', loginLimiter, async (req, res) => {
  var { username, password } = req.body || {}

  if (!username || !password) {
    return res
      .status(400)
      .json({ success: false, error: 'Benutzername und Passwort erforderlich' })
  }

  var user = getUserByUsername(username)
  if (!user) {
    return res
      .status(401)
      .json({ success: false, error: 'Benutzername oder Passwort falsch' })
  }

  var ok = await bcrypt.compare(password, user.password_hash)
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
  var names = getNamesForUser(req.session.userId)
  res.json({ success: true, username: req.session.username, names })
})

module.exports = router
