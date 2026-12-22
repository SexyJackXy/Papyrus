var cookies = 'dienste_csv'
var reservedNames = [
  'ALvD',
  'DD',
  'LD 2',
  'HLD',
  'EAL',
  'BvD',
  'LFüGr',
  'Schichtführer',
  'Frei',
  '1. Dispo',
  '2. Dispo',
  '3. Dispo',
  'LD 1',
  'FüAss',
  'LF 1 Fü',
  'LF 1 Ma',
  'LF 1 ATF',
  'LF 1 ATM',
  'LF 1 WTF',
  'LF 1 WTM',
  'LF 2 Fü',
  'LF 2 Ma',
  'LF 2 ATF',
  'LF 2 ATM',
  'LF 2 WTF',
  'LF 2 WTM',
  'LF 2 Ma',
  'Schw.Retter',
  'DLK1 Fü',
  'DLK1 Ma',
  'SoFzg Fü',
  'SoFzg Ma',
  'KEF Fü',
  'KEF Ma',
  'Fwk Fü',
  'Fwk Ma',
  'Maschinist',
  'Kantine',
  'Wäsche',
  'Getränke',
  'ZAW',
  'ZSW',
  'Abrufschicht',
  'KFZ',
  'Kleiderkammer',
  'Kantine1',
  'Kantine2',
  'Fahrzeugführer'
]

function readFromFile(file) {
  file.arrayBuffer().then(b => {
    var candidates = [
      new TextDecoder('utf-8').decode(b),
      new TextDecoder('windows-1252').decode(b),
      new TextDecoder('utf-16le').decode(b)
    ]

    var t = candidates[0],
      best = -1e9

    for (var c of candidates) {
      var sc = 0
      if (c.includes('{')) sc += 5
      if (c.includes(',')) sc += 2
      if (/[a-zA-Z]{3,}/.test(c)) sc += 5
      if (c.includes('�')) sc -= 10
      if (sc > best) (best = sc), (t = c)
    }

    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1)

    var parsed = parseContent(t)

    localStorage.setItem(cookies, JSON.stringify(parsed))
  })

  return 'Datei ' + file.name + ' erfolgreich hochgeladen'
}

function parseContent(t) {
  if (!t) return []
  try {
    var data = JSON.parse(t)
    if (!Array.isArray(data)) return []

    return data
      .filter(e => e && typeof e.role === 'string')
      .map(e => ({ role: e.role.trim(), name: (e.name || '').trim() }))
  } catch (e) {
    console.error('Parse Error:', e)
    return []
  }
}

function getContent() {
  var raw = localStorage.getItem(cookies)
  return raw ? JSON.parse(raw) : []
}

function setActive(clickedElement) {
  var allPersons = Array.from(document.querySelectorAll('.person'));
  var clickedName = clickedElement.textContent.trim();
  var clickedPerson = allPersons.filter(person => person.textContent.trim() === clickedName);
  var countName = allPersons.filter(person => person.textContent.trim() === clickedName).length
  var notAllowedName = reservedNames.includes(clickedName) ? '' : clickedName

  if (!notAllowedName) return;

  var clickedPresent = clickedElement.getAttribute('present');
  var present = clickedElement.getAttribute('present')

  if (countName < 2) {
    if (present === 'true') {
      clickedElement.setAttribute('present', 'false')
    }
    else {
      clickedElement.setAttribute('present', 'true')
    }
  }

  else {
    var matchingPersons = clickedPerson.filter(person =>
      person !== clickedElement &&
      person.getAttribute('present') === clickedPresent
    );

    var elementsToChange = matchingPersons.length > 0
      ? [clickedElement, ...matchingPersons]
      : [clickedElement];

    elementsToChange.forEach(person => {
      var present = person.getAttribute('present');

      person.setAttribute(
        'present',
        present === 'true' ? 'false' : 'true'
      );
    });
  }

  scheduleSave()
}

function setOutOfHouse(clickedElement) {
  var persons = clickedElement.querySelectorAll('.person')

  persons.forEach(pers => {
    var backgroundColor = pers.style.backgroundColor
    if (backgroundColor !== 'rgb(255, 42, 28)') {
      pers.style.backgroundColor = "#ff2a1c"
      pers.setAttribute('outOfHouse', true)
    }
    else {
      pers.style.backgroundColor = 'rgb(182, 213, 251)'
      pers.setAttribute('outOfHouse', false)
    }
  });

  scheduleSave()
}

function dashboardSwitcher() {
  var now = new Date();
  var currentMinutes = now.getHours() * 60 + now.getMinutes();
  var start = 6 * 60;       // 06:00
  var end = 7 * 60 + 10;    // 07:30
  var path = window.location.pathname
  var pageName = path.split('/').pop()

  const inWindow = currentMinutes >= start && currentMinutes <= end

  if (inWindow && pageName === 'dashboard.html') {
    window.location.replace('../views/index.html')
  }
  else if (!inWindow && pageName === 'index.html') {
    window.location.replace('../views/dashboard.html')
  }
}

function reportToServer(source, data) {
  try {
    var d = Array.isArray(data) ? data.find(function (e) { return e.role === 'Date' }) : null
    fetch('/api/client-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page: window.location.pathname.split('/').pop(),
        source: source, // server | server-fixedData | server-leer | localStorage
        dateRow: d ? d.name.trim() : '?',
        count: Array.isArray(data) ? data.length : 0
      })
    })
  } catch (e) { }
}

async function loadContent() {
  var res
  var path = window.location.pathname
  var pageName = path.split('/').pop()
  var settings = await window.DiensteSettings.loadSettings()

  if (location.host === 'localhost:3000') {
    document.documentElement.style.setProperty('--color-primary', '#1c5fff');
  }

  if (settings.showArbeitsdienste === false) {
    var station = document.getElementById('showStation')
    if (station) station.style.display = 'none'
  }

  if (settings.showDuty === false) {
    var activityPlan = document.querySelector('.activityPlan')
    var activityDialog = document.getElementById('activityDialog')
    if (activityDialog) activityDialog.style.display = 'none'
    if (activityPlan) activityPlan.style.display = 'none'
  }

  if (settings.showWachabteilung === false) {
    var workShores = document.getElementById('teamUsed')
    if (workShores) workShores.style.display = 'none'
  }

  if (settings.switchAppearance === true) {

  }


  try {
    if (pageName === 'index.html' || pageName === 'dashboard.html' || pageName === 'catering.html') {
      res = await fetch('/api/latest-schedule', { cache: 'no-store' })
    } else if (pageName === 'temporaryPlan.html') {
      res = await fetch('/api/latest-temporary-schedule', { cache: 'no-store' })
    } else if (pageName === 'activityPlan.html') {
      res = await fetch('/api/latest-schedule', { cache: 'no-store' })
    }

    if (res && res.ok) {
      var json = await res.json()
      if (json.success) {
        if (json.data) {
          localStorage.setItem(cookies, JSON.stringify(json.data))
          reportToServer('server', json.data)
          return json.data
        } else if (json.fixedData) {
          reportToServer('server-fixedData', json.fixedData)
          return json.fixedData
        }
      }
      // Server sagt "keine Einteilung" -> lokalen Cache nicht weiterverwenden
      localStorage.removeItem(cookies)
      reportToServer('server-leer', [])
      return []
    }
  }
  catch (e) {
    console.warn(
      'Konnte Einteilung nicht vom Server laden, nutze lokalen Zwischenspeicher:',
      e
    )
  }

  var local = getContent()
  reportToServer('localStorage', local)
  return local
}

async function loadYesterdayContent() {
  try {
    var res = await fetch('/api/yesterday-schedule')
    if (!res.ok) return []
    var json = await res.json()
    return json.success && Array.isArray(json.data) ? json.data : []
  } catch (e) {
    console.warn('Gestriger Plan konnte nicht geladen werden:', e)
    return []
  }
}

function renderOldShift(assignment) {
  var root = document.querySelector('.oldShift')
  if (!root || !assignment) return

  assignment.forEach(({ role, name }) => {
    if (!name) return

    var el = root.querySelector(`.person[data-role="${role}"]`)
    if (!el) return // Frei, Date usw. gibt es in der gehenden Schicht nicht

    el.textContent = name
    updatePersonColor(el)
  })
}

function clearCookies() {
  localStorage.removeItem(cookies)
  document.querySelectorAll('.person').forEach(e => (e.textContent = 'Frei'))

  return 'Einteilung Zurückgesetzt'
}

function serializeAssignments() {
  var result = []
  var scope = document.querySelector('.newShift') || document

  scope.querySelectorAll('.person[data-role]').forEach(el => {
    var role = el.dataset.role
    var text = el.textContent.trim()
    var name = reservedNames.includes(text) ? '' : text
    var present = el.getAttribute('present')
    var outOfHouse = el.getAttribute('outOfHouse')
    result.push({ role, name, present, outOfHouse })
  })

  document.querySelectorAll('#teamFree .card').forEach(el => {
    var name = el.textContent.trim()
    if (name) result.push({ role: 'Frei', name })
  })

  document.querySelectorAll('#teamUsed .card').forEach(el => {
    var name = el.textContent.trim()
    if (name) result.push({ role: 'Used', name })
  })

  document.querySelectorAll('#triggeredSpace .card').forEach(el => {
    var name = el.textContent.trim()
    if (name) result.push({ role: 'Triggerd', name })
  })

  return result
}

var saveTimer = null

// Speichert den aktuellen Stand (leicht verzögert, damit bei schnellen
// Mehrfachänderungen nicht jede einzelne einen eigenen Request auslöst).
function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    var data = serializeAssignments()
    localStorage.setItem(cookies, JSON.stringify(data))

    try {
      await fetch('/api/save-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data })
      })
    } catch (e) {
      console.warn(
        'Änderung konnte nicht auf dem Server gespeichert werden:',
        e
      )
    }
  }, 400)
}

function temporaryScheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    var data = serializeAssignments()
    localStorage.setItem(cookies, JSON.stringify(data))

    try {
      await fetch('/api/save-temporary-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data })
      })
    } catch (e) {
      console.warn(
        'Änderung konnte nicht auf dem Server gespeichert werden:',
        e
      )
    }
  }, 400)
}

function activityScheduleSave() {
  clearTimeout(saveTimer)
  var data = serializeAssignments()
  saveTimer = setTimeout(async () => {
    try {
      await fetch('/api/save-activity-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data })
      })
    } catch (e) {
      console.warn(
        'Aktivitätsplan konnte nicht auf dem Server gespeichert werden:',
        e
      )
    }
  }, 400)
}

async function removeFromSchedule(draggedEl) {
  clearTimeout(saveTimer)
  var name = draggedEl.textContent
  var department = draggedEl.id
  var role = null;

  if (!department) {
    return
  }

  try {
    await fetch('/api/delete-schedule-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ department, name, role })
    })
  } catch (e) {
    console.warn(
      'Aktivitätsplan konnte nicht auf dem Server gespeichert werden:',
      e
    )
  }
}

function renderAssignments(assignment) {
  var i = 0
  var freeTeamParent = document.getElementById('teamFree')
  var freeTeam = freeTeamParent.querySelector('#innerTeam')
  var usedTeamParent = document.getElementById('teamUsed')
  var usedTeam = usedTeamParent.querySelector('#innerTeam')

  if (!freeTeam) return
  if (!usedTeam) return

  assignment.forEach(({ role, name, present, outOfHouse }) => {
    if (!name) return

    if (role === 'Frei') {
      i++

      var d = document.createElement('div')
      d.className = 'card'
      d.setAttribute('draggable', !reservedNames.includes(name))
      d.setAttribute('present', present)
      d.setAttribute('outOfHouse', outOfHouse)
      d.innerHTML = name
      freeTeam.appendChild(d)
      return
    }

    if (role === 'Used') {
      i++

      var d = document.createElement('div')
      d.className = 'card'
      d.setAttribute('draggable', !reservedNames.includes(name))
      d.setAttribute('present', present)
      d.setAttribute('outOfHouse', outOfHouse)
      d.innerHTML = name
      usedTeam.appendChild(d)
      return
    }

    if (window.location.pathname.split('/').pop() === 'temporaryPlan.html') {
      var triggertTeamParent = document.getElementById('triggeredSpace')
      var triggerdTeam = triggertTeamParent.querySelector('#innerTeam')

      if (!triggerdTeam) return
      if (role === 'Triggerd') {
        i++

        var d = document.createElement('div')
        d.className = 'card'
        d.setAttribute('draggable', !reservedNames.includes(name))
        d.innerHTML = name
        d.style.backgroundColor = '#af2a1c'
        d.style.color = 'var(--color-text-on-primary)'
        triggerdTeam.appendChild(d)
        return
      }
    }

    var scope = document.querySelector('.newShift') || document
    var el = scope.querySelector(`.person[data-role="${role}"]`)
    if (!el) return

    el.setAttribute('present', present)
    el.setAttribute('outOfHouse', outOfHouse)
    el.textContent = name
    updatePersonColor(el)
  })

  if (i > 0) {
    var t = document.querySelector('.freeTeamSpace')
    t.style.display = 'flex'
  }

  importNotWorkingPeople()
}

var dnd = window.DragAndDrop
  ? window.DragAndDrop.createDragAndDrop({
    reservedNames,
    scheduleSave,
    temporaryScheduleSave,
    activityScheduleSave,
    exportNotWorkingPeople,
    removeFromSchedule
  })
  : { initDragAndDrop: () => { }, updatePersonColor: () => { } }

var initDragAndDrop = dnd.initDragAndDrop
var updatePersonColor = dnd.updatePersonColor

function initDeleteButtons() {
  var deleteBtns = document.querySelectorAll('.close')
  var poolParent = document.getElementById('teamFree')
  var pool = poolParent.querySelector('#innerTeam')

  deleteBtns.forEach(btn => {
    btn.addEventListener('click', event => {
      var parent = event.currentTarget.closest('.vehicle')
      var persons = parent.querySelectorAll('.person')

      persons.forEach(p => {
        var oldPerson = p.textContent.trim()
        var c = document.createElement('div')

        if (reservedNames.includes(oldPerson)) {
          return
        }

        p.style.backgroundColor = 'var(--color-card-bg)'
        c.className = 'card'
        p.textContent = p.dataset.default || 'Frei'
        p.draggable = false
        c.setAttribute('draggable', !reservedNames.includes(oldPerson))
        c.textContent = oldPerson

        pool.appendChild(c)
      })

      scheduleSave()
    })
  })
}

async function logout() {
  try {
    var res = await fetch('/api/logout', { method: 'POST' })
    var data = await res.json()
    window.location.href = data.redirect || 'login.html'
  } catch (e) {
    console.error('Logout fehlgeschlagen:', e)
    window.location.href = 'login.html'
  }
}

async function exportNotWorkingPeople(movedEl) {
  var parent = movedEl.parentElement
  var departmentShort = parent.parentElement.id
  var person = movedEl.textContent.trim()

  var data = { name: person, department: departmentShort, role: null, present: "true" }

  try {
    var res = await fetch('/api/export-not-working-person', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
    var result = await res.json()
    if (!res.ok || !result.success) {
      console.error('Export abgelehnt:', result.error || res.status)
    }
  } catch (e) {
    console.error('Export fehlgeschlagen:', e)
  }
}

async function importNotWorkingPeople() {
  var res = await fetch('/api/import-not-working-persons', {
    credentials: 'include' // oder 'same-origin'
  })
  var result = await res.json()

  if (result.length > 0) {
    var poolParent = document.getElementById('teamFree')
    var freeTeam = poolParent.querySelector('#innerTeam')

    result.forEach(({ department, name }) => {
      if (!name) return

      var div = document.createElement('div')
      div.className = 'card'
      div.setAttribute('draggable', !reservedNames.includes(name))
      div.innerHTML = name
      div.setAttribute('id', department)
      freeTeam.appendChild(div)
      return
    })
  }
}

// Blendet alle Elemente mit data-auth="required" nur für eingeloggte Nutzer ein
async function applyAuthVisibility() {
  var userForSettings = ['wals', 'admin', 'root']
  var required = document.querySelectorAll('[data-auth="required"]')
  var guestOnly = document.querySelectorAll('[data-auth="guest"]')
  if (!required.length && !guestOnly.length) return

  var loggedIn = false
  var username = ''
  try {
    var res = await fetch('/api/me', {
      credentials: 'same-origin',
      cache: 'no-store'
    })
    if (res.ok) {
      var data = await res.json()
      loggedIn = !!data.success
      username = (data.username || '').toLowerCase()
    }
  } catch (e) {
    return // Netzwerkfehler -> Ausgangszustand lassen
  }

  var canEditSettings = loggedIn && userForSettings.includes(username)

  required.forEach(el => {
    var isSettingsLink = el.matches('a[href$="settings.html"]')
    el.hidden = isSettingsLink ? !canEditSettings : !loggedIn
  })
  guestOnly.forEach(el => { el.hidden = loggedIn })
}

async function reversePreviousStep() {
  var resetResponse = await fetch('/api/reset-schedule', { method: 'POST' })
  if (!resetResponse.ok) {
    var body = await resetResponse.json().catch(() => ({}))
    throw new Error(body.error || `HTTP ${resetResponse.status}`)
  }

  localStorage.removeItem(cookies)

  loadContent()

  window.location.reload()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', applyAuthVisibility)
} else {
  applyAuthVisibility()
}

window.Dienste = {
  initDragAndDrop,
  dashboardSwitcher,
  readFromFile,
  getContent,
  loadContent,
  loadYesterdayContent,
  renderOldShift,
  clearCookies,
  parseContent,
  renderAssignments,
  initDeleteButtons,
  logout,
  setActive,
  setOutOfHouse
}