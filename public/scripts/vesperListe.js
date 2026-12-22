var cookies = 'dienste_csv'
var MAIL_TO = 'Yannick.Pilz@heilbronn.de' // hier die Empfängeradresse eintragen
var sign = "\n \n Die ist eine Automatisierte Email" + "\n" + "Mit einem gruß aus der Küche" + "\n" + "Ihr Kantinen Personal"

function containsNumbers(str) {
    return /\d/.test(str);
}

function formatDateGerman(timestamp) {
    var date = new Date(timestamp);
    var monate = [
        "Januar", "Februar", "März", "April", "Mai", "Juni",
        "Juli", "August", "September", "Oktober", "November", "Dezember"
    ];
    var tag = String(date.getDate()).padStart(2, '0');
    var monat = monate[date.getMonth()];
    var jahr = date.getFullYear();
    return `${tag} ${monat} ${jahr}`;
}

function askForName() {
    return new Promise((resolve) => {
        const popup = document.getElementById("namePopup");
        const form = document.getElementById("namePopupForm");
        const firstInput = document.getElementById("popupFirstName");
        const lastInput = document.getElementById("popupLastName");
        let submitted = false;

        firstInput.value = "";
        lastInput.value = "";

        form.onsubmit = () => { submitted = true; };
        popup.onclose = () => {
            resolve(submitted
                ? { firstName: firstInput.value.trim(), lastName: lastInput.value.trim() }
                : null);
        };

        popup.showModal();
        firstInput.focus();
    });
}

async function addNewRow(firstName, lastName) {
    if (!firstName?.trim() && !lastName?.trim()) {
        const result = await askForName();
        if (!result) return; // abgebrochen
        firstName = result.firstName;
        lastName = result.lastName;
    }

    var orderListNames = document.getElementById("nameList")

    var nameDiv = document.createElement("div");
    nameDiv.className = "nameDiv"
    nameDiv.id = "nameDiv"
    nameDiv.textContent = `${lastName}, ${firstName}`

    orderListNames.appendChild(nameDiv)
}

function getContent() {
    var raw = localStorage.getItem(cookies)
    return raw ? JSON.parse(raw) : []
}

async function loadShift(data) {
    var originalNames = []
    var shift = []
    var sortedNames

    data.forEach(element => {
        if (containsNumbers(element.name)) {
            return;
        }
        var fullName = element.name
        var formattedName = fullName.split(", ")
        originalNames.push(formattedName)
        sortedNames = originalNames.sort()
    });

    var res = Array.from(new Set(sortedNames.map(JSON.stringify))).map(JSON.parse);

    res.forEach(name => {
        shift.push({ lastName: name[0], firstName: name[1] })
    })

    shift.forEach(worker => {
        addNewRow(worker.firstName, worker.lastName)
    })
}

async function loadStaff() {
    try {
        var res = await fetch('/api/staff-list', { cache: 'no-store' })
        if (!res.ok) return
        var names = await res.json()

        var existing = new Set(
            Array.from(document.querySelectorAll('#nameList .nameDiv'))
                .map(el => el.textContent.trim())
        )

        names.forEach(function (n) {
            var label = n.lastName + ',' + n.firstName
            if (existing.has(label)) return
            addNewRow(n.firstName, n.lastName)
        })
    } catch (e) {
        console.warn('Statische Namensliste konnte nicht geladen werden:', e)
    }
}

// function addUpCounter() {
//     var coffeDown = document.getElementById("coffeDown");
//     var coffeNumber = document.getElementById("coffeNumber");
//     var coffeeUp = document.getElementById("coffeUp");
//     var milkDown = document.getElementById("milkDown");
//     var milkNumber = document.getElementById("milkNumber");
//     var milkUp = document.getElementById("milkUp");


//     coffeDown.addEventListener("click", function () {
//         var n = Number(coffeNumber.textContent);
//         if (n > 0) {
//             coffeNumber.textContent = n - 1;
//         }
//     });

//     coffeeUp.addEventListener("click", function () {
//         var n = Number(coffeNumber.textContent);
//         coffeNumber.textContent = n + 1;
//     });

//     milkDown.addEventListener("click", function () {
//         var n = Number(milkNumber.textContent);
//         if (n > 0) {
//             milkNumber.textContent = n - 1;
//         }
//     });

//     milkUp.addEventListener("click", function () {
//         var n = Number(milkNumber.textContent);
//         milkNumber.textContent = n + 1;
//     });
// }

async function sendMail(element) {
    var sendMailFrom = element.parentElement.className

    if (sendMailFrom === 'mainFoodOrder') {
        var orderPerson = document.getElementById('orderPerson')
        var orderMenu = document.getElementById('orderMenu')
        var order = []
        var items = []
        var orderLines = orderMenu.querySelectorAll('.orderLine')
        var mailTo = toMail(orderPerson.textContent);

        orderLines.forEach(line => {
            var article = line.querySelector('#article').textContent
            var amound = line.querySelector('#counterNumber').textContent

            items.push({ article: article, quantity: Number(amound) })

            var line = article + ": " + amound

            order.push(line + '\n')
        })

        var saved = await saveOrder(orderPerson.textContent.trim(), items)
        if (!saved) return

        var headline = "Sie haben folgndes zum Essen bestellt"

        window.location.href = "mailto:" + mailTo +
            "?subject=" + encodeURIComponent("[PAPYRUS] Ihre Vesper bestellung von Heute") +
            "&body=" + encodeURIComponent(headline + '\n' + order + sign)
    }
    else {
        var mailText

        var coffee = Number(document.getElementById("coffeNumber").textContent)
        var milk = Number(document.getElementById("milkNumber").textContent)

        var einsatz = document.getElementById('checkEinsatz').checked        // true / false
        var besprechung = document.getElementById('checkBesprechung').checked // true / false

        var abteilung = document.getElementById('abteilung')
        var abteilungText = abteilung.options[abteilung.selectedIndex].text   // z. B. "Amt 37.1"

        var mainText = "Es wurden in der Kaffeebar folgende gegenstände genommen: \n"

        var subject = "[PAPYRUS] Bestellung in der Kaffebar"
        var body = "Kaffee: " + coffee + "\r\nMilch: " + milk + "\n"

        var secondaryText = "\n Diese waren für folgenden Anlass:"

        if (einsatz) mailText = mainText + body + secondaryText + "\r\nVeranstaltung: Einsatz" + sign
        if (besprechung) mailText = mainText + body + secondaryText + "\r\nVeranstaltung: Besprechung (" + abteilungText + ")" + sign



        window.location.href = "mailto:" + MAIL_TO +
            "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(mailText)
    }

    window.location.href = "catering.html"
}

async function setOrder() {
    var res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return
    var me = await res.json()

    var nameList = document.getElementById("nameList")
    var timestamp = new Date();
    var kantineLogedIn = me.success && String(me.username).toLowerCase() === 'kantine'
    var happyHour = timestamp.getHours() + ":" + timestamp.getMinutes();

    console.log(kantineLogedIn)

    nameList.addEventListener("click", function (event) {
        if (happyHour > "8:00" && kantineLogedIn === false) {
            console.log("Sorry du darfst nichts mehr bestellen.")
        }
        else {
            var personalCard = event.target.closest(".nameDiv")
            var orderPerson = personalCard.textContent
            var homeSection = document.getElementById("homeSection")
            var foodOrder = document.getElementById("foodOrder")

            if (orderPerson) {
                homeSection.style.display = "none"
                foodOrder.style.display = "block"
            }

            var orderName = document.getElementById("orderPerson")
            orderName.textContent = orderPerson
        }
    })
}


function loadHTMLonLoad() {
    var orderMenu = document.getElementById('orderMenu')
    var orderLines = orderMenu.querySelectorAll('.orderLine')

    orderLines.forEach(line => {
        line.appendChild(creatingCounterDiv()) // pro Zeile ein neuer Counter
    })
}

function creatingCounterDiv() {
    var counterDiv = document.createElement('div')
    var counterDown = document.createElement('div')
    var counterNumber = document.createElement('div')
    var counterUp = document.createElement('div')

    counterDiv.className = 'counter'

    counterDown.className = 'button'
    counterDown.id = 'counterDown'
    counterDown.textContent = '-'
    counterUp.className = 'button'
    counterUp.id = 'counterUp'
    counterUp.textContent = '+'
    counterNumber.className = 'number'
    counterNumber.id = 'counterNumber'
    counterNumber.textContent = '0'

    counterDown.addEventListener('click', function () {
        var n = Number(counterNumber.textContent)
        if (n > 0) counterNumber.textContent = n - 1
    })

    counterUp.addEventListener('click', function () {
        counterNumber.textContent = Number(counterNumber.textContent) + 1
    })

    counterDiv.appendChild(counterDown)
    counterDiv.appendChild(counterNumber)
    counterDiv.appendChild(counterUp)

    return counterDiv
}

function normalize(s) {
    return s
        .replace(/ä/gi, "ae").replace(/ö/gi, "oe").replace(/ü/gi, "ue").replace(/ß/g, "ss")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "-");
}

function toMail(name, domain = "mail.de") {
    const parts = name.split(",");
    if (parts.length !== 2) throw new Error(`Ungültiges Namensformat: "${name}"`);
    const [nachname, vorname] = parts.map(s => normalize(s.trim()));
    return `${vorname}.${nachname}@${domain}`.toLowerCase();
}

function openCoffee() {
    var homeSection = document.getElementById('homeSection')
    var cafeBar = document.getElementById('cafeBar')

    homeSection.style.display = 'none'
    cafeBar.style.display = 'block'
}

async function saveOrder(person, items) {
    try {
        var res = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ person: person, items: items })
        })
        var data = await res.json()
        if (!res.ok || !data.success) throw new Error(data.error || 'HTTP ' + res.status)
        return true
    } catch (e) {
        console.error('Bestellung konnte nicht gespeichert werden:', e)
        alert('Die Bestellung konnte nicht gespeichert werden. Bitte erneut versuchen.')
        return false
    }
}

// Button nur für den Benutzer "Kantine" einblenden (die echte Prüfung macht der Server)
async function showKantineButton() {
    try {
        var res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' })
        if (!res.ok) return
        var me = await res.json()
        if (me.success && String(me.username).toLowerCase() === 'kantine') {
            document.getElementById('kantineBtn').hidden = false
        }
    } catch (e) { }
}

var overviewTimer = null

function openOverview() {
    document.getElementById('homeSection').style.display = 'none'
    document.getElementById('orderOverview').style.display = 'block'

    var dateInput = document.getElementById('overviewDate')
    if (!dateInput.value) dateInput.value = new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD

    loadOverview(dateInput.value)
    overviewTimer = setInterval(function () { loadOverview(dateInput.value) }, 30000)
}

function closeOverview() {
    clearInterval(overviewTimer)
    document.getElementById('orderOverview').style.display = 'none'
    document.getElementById('homeSection').style.display = 'block'
}

function fillTable(tbody, rows, emptyText) {
    tbody.textContent = ''
    if (!rows.length) rows = [[emptyText, '']]
    rows.forEach(function (cells) {
        var tr = document.createElement('tr')
        cells.forEach(function (c) {
            var td = document.createElement('td')
            td.textContent = c          // textContent statt innerHTML: Namen kommen von öffentlichen Eingaben
            tr.appendChild(td)
        })
        tbody.appendChild(tr)
    })
}

async function loadOverview(date) {
    var totalsBody = document.getElementById('totalsBody')
    var personsBody = document.getElementById('personsBody')

    try {
        var res = await fetch('/api/orders/summary?date=' + encodeURIComponent(date), { cache: 'no-store' })
        var data = await res.json()
        if (!res.ok || !data.success) throw new Error(data.error || 'HTTP ' + res.status)

        document.getElementById('overviewTotalItems').textContent = data.totalItems

        fillTable(totalsBody,
            data.totals.map(function (t) { return [t.article, t.total] }),
            'Keine Bestellungen')

        var byPerson = new Map()
        data.orders.forEach(function (o) {
            if (!byPerson.has(o.person)) byPerson.set(o.person, [])
            byPerson.get(o.person).push(o.quantity + '× ' + o.article)
        })

        document.getElementById('overviewPersonCount').textContent = byPerson.size
        fillTable(personsBody,
            Array.from(byPerson, function (e) { return [e[0], e[1].join(', ')] }),
            'Keine Bestellungen')
    } catch (e) {
        console.error('Übersicht konnte nicht geladen werden:', e)
        fillTable(totalsBody, [], 'Übersicht nicht verfügbar (bitte als Kantine einloggen)')
    }
}