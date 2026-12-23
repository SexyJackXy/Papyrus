// Vergleich von altem und neuem Dienstplan
var MULTI_ROLES = ['Frei', 'Used']
var IGNORE_ROLES = ['Wäsche', 'Getränke', 'ZAW', 'ZSW', 'KFZ', 'Abrufschicht', 'Kantine2', 'Kantine1', 'BvD', 'Schichtführer']

function findMatch(list, item) {
  return MULTI_ROLES.includes(item.role)
    ? list.findIndex(x => x.role === item.role && x.name === item.name)
    : list.findIndex(x => x.role === item.role)
}

function diffSchedule(currentdata, data) {
  var merged = [...currentdata]
  var neu = [], geaendert = [], geloescht = []

  for (var item of data) {
    var idx = findMatch(merged, item)
    if (idx === -1) {
      neu.push(item)
      merged.push(item)
    } else if (JSON.stringify(merged[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: merged[idx], nachher: item })
      merged[idx] = item
    }
  }

  for (var cur of currentdata) {
    if (IGNORE_ROLES.includes(cur.role)) continue
    var nochVorhanden
    if (MULTI_ROLES.includes(cur.role)) {
      nochVorhanden = data.some(item => item.role === cur.role && item.name === cur.name)
    }
    else {
      nochVorhanden = data.some(item => item.role === cur.role)
    }

    if (!nochVorhanden) {
      geloescht.push(cur)
      var i = merged.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) merged.splice(i, 1)
    }
  }

  return { merged, neu, geaendert, geloescht }
}

function checkActivitys(currentdata, data) {
  var curData = [...currentdata]
  var neu = [], geaendert = [], geloescht = []

  var roles = []

  data.forEach(data => {
    roles.push(data.role)
  })

  var curDataRoles = curData.filter(item => roles.includes(item.role));

  for (var item of data) {
    var idx = findMatch(curData, item)
    if (idx === -1) {
      neu.push(item)
      curData.push(item)
    } else if (JSON.stringify(curData[idx]) !== JSON.stringify(item)) {
      geaendert.push({ vorher: curData[idx], nachher: item })
      curData[idx] = item
    }
  }

  for (var cur of curDataRoles) {
    if (!IGNORE_ROLES.includes(cur.role)) continue
    var nochVorhanden = MULTI_ROLES.includes(cur.role)
      ? data.some(item => item.role === cur.role && item.name === cur.name)
      : data.some(item => item.role === cur.role)

    if (!nochVorhanden) {
      geloescht.push(cur)
      var i = curData.findIndex(m => JSON.stringify(m) === JSON.stringify(cur))
      if (i !== -1) curData.splice(i, 1) // ✅ korrekt: curData
    }
  }
  return { neu, geaendert, geloescht, curData }
}

module.exports = { diffSchedule, checkActivitys }
