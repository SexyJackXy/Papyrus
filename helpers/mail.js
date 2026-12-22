var nodemailer = require('nodemailer')

var transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 25),
  secure: process.env.SMTP_PORT === '465',
  auth: process.env.SMTP_USER
    ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    : undefined,
  connectionTimeout: 10000
})

function normalize(s) {
  return s.trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9.-]/g, '') // verhindert eingeschleuste Adressen
}

async function sendOrderMail(person, items) {
  var parts = person.split(',')
  if (parts.length !== 2) throw new Error('Ungültiges Namensformat: ' + person)
  var to = normalize(parts[1]) + '.' + normalize(parts[0]) + '@' + process.env.MAIL_DOMAIN

  await transport.sendMail({
    from: process.env.MAIL_FROM,
    to: to,
    subject: '[PAPYRUS] Ihre Vesperbestellung von heute',
    text: 'Sie haben Folgendes zum Essen bestellt:\n\n' +
      items.map(i => i.article + ': ' + i.quantity).join('\n') +
      '\n\nDies ist eine automatisierte E-Mail.\nMit einem Gruß aus der Küche\nIhr Kantinenpersonal'
  })
}

module.exports = { sendOrderMail }