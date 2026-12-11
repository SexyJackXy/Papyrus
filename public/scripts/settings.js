; (function () {
  function getCheckboxes() {
    return {
      showWachabteilung: document.getElementById('showWachabteilung'),
      showArbeitsdienste: document.getElementById('showArbeitsdienste'),
      showDuty: document.getElementById('showDuty'),
      switchAppearance: document.getElementById('switchAppearance')
    }
  }

  async function loadSettings() {
    var settings = await fetch('/api/load-settings').then(r => r.json())
    var settingCheckboxes = getCheckboxes()

    Object.entries(settingCheckboxes).forEach(([key, el]) => {
      if (el) el.checked = !!settings[key]
    })

    return settings
  }

  async function saveSettings() {
    var settingCheckboxes = getCheckboxes()
    var settings = {}
    Object.entries(settingCheckboxes).forEach(([key, el]) => {
      settings[key] = el ? el.checked : false
    })

    var result = await fetch('/api/save-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    }).then(r => r.json())
    return result
  }

  function initSettingsPage() {
    loadSettings()

    if (location.host === 'localhost:3000') {
      document.documentElement.style.setProperty('--color-primary', '#1c5fff');
      document.documentElement.style.setProperty('--color-primary-dark', '#164ac7')
    }

    var saveBtn = document.getElementById('Save')
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        var p = saveBtn.querySelector('p')
        var originalText = p ? p.textContent : null

        await saveSettings()

        if (p) {
          p.textContent = 'Gespeichert!'
          setTimeout(() => {
            p.textContent = originalText
          }, 2000)
        }
      })
    }
  }

  var MAX_PLANS = 7

  async function loadUpcomingPlans() {
    console.log('test')

    var list = document.getElementById('upcomingPlansList')
    if (!list) return
    list.innerHTML = ''

    var res = await fetch('/api/load-upcoming-plans').then(r => r.json())

    if (!res.data || res.data.length === 0) {
      var empty = document.createElement('li')
      empty.textContent = 'Keine Pläne vorhanden'
      list.appendChild(empty)
      return
    }

    res.data.slice(0, MAX_PLANS).forEach(name => {
      var li = document.createElement('li')
      var a = document.createElement('a')
      a.href = '/upcoming-plans/' + encodeURIComponent(name)
      a.target = '_blank'
      a.rel = 'noopener'
      a.textContent = name.replace(/\.pdf$/i, '')
      li.appendChild(a)
      list.appendChild(li)
    })
  }

  function initPdfImport() {
    var inputPdf = document.getElementById('inputPdf')
    var btnUpload = document.getElementById('btnUpload')
    var pdfResult = document.getElementById('pdfResult')
    if (!inputPdf || !btnUpload) return

    inputPdf.addEventListener('change', async () => {
      var file = inputPdf.files[0]
      if (!file) return

      var base = await new Promise((resolve, reject) => {
        var reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(file)
      })

      await fetch('/api/save-upcoming-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base, filename: file.name })
      }).then(r => r.json())

      var result = await fetch('/api/extract-and-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64: base })
      }).then(r => r.json())

      localStorage.setItem('dienste_csv', JSON.stringify(result.data))
      inputPdf.value = '' // gleiche Datei darf erneut gewählt werden
      loadUpcomingPlans() // Liste aktualisieren

      if (pdfResult) {
        pdfResult.textContent = 'Erfolgreich importiert'
        setTimeout(() => { pdfResult.textContent = '' }, 2000)
      }

      var p = btnUpload.querySelector('p')
      if (p) {
        var originalText = p.textContent
        p.textContent = 'Gespeichert!'
        setTimeout(() => { p.textContent = originalText }, 2000)
      }
    })

    btnUpload.addEventListener('click', () => inputPdf.click())
  }

  function initReset() {
    var btnReset = document.getElementById('btnReset')
    var resetResult = document.getElementById('resetResult')
    if (!btnReset) return

    btnReset.addEventListener('click', async () => {
      var res = window.Dienste.clearCookies()
      var response = await fetch('/api/reset-schedule', { method: 'POST' })
      var responseTemp = await fetch('/api/reset-temporary-schedule', { method: 'POST' })

      if (!response.ok && !responseTemp.ok) {
        var body = await response.json().catch(() => ({}))
        throw new Error(body.error || `HTTP ${response.status}`)
      }

      if (resetResult) {
        resetResult.textContent = res
        setTimeout(() => { resetResult.textContent = '' }, 2000)
      }
    })
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadUpcomingPlans()
    initPdfImport()
    initReset()
    if (document.getElementById('Save')) {
      initSettingsPage()
    }
  })

  window.DiensteSettings = {
    loadSettings,
    saveSettings,
  }
})()