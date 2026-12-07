var cookies = 'dienste_csv'
var MAIL_TO = 'Yannick.Pilz@heilbronn.de' // hier die Empfängeradresse eintragen
var sign = "\n \n Die ist eine Automatisierte Email" + "\n" + "Mit freundlichen Grüßen" + "\n" + "Pia"

function containsNumbers(str) {
    return /\d/.test(str);
}

function addNewRow(firstName, lastName) {
    var orderListNames = document.getElementById("nameList")

    var nameDiv = document.createElement("div");
    nameDiv.className = "nameDiv"
    nameDiv.id = "nameDiv"
    nameDiv.textContent = `${lastName},${firstName}`

    orderListNames.appendChild(nameDiv)

    // var rows = document.querySelectorAll('.tableRow');
    // var lastRow = rows[rows.length - 1];
    // lastRow.insertAdjacentHTML('afterend', finalRow)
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

function addUpCounter() {
    var coffeDown = document.getElementById("coffeDown");
    var coffeNumber = document.getElementById("coffeNumber");
    var coffeeUp = document.getElementById("coffeUp");
    var milkDown = document.getElementById("milkDown");
    var milkNumber = document.getElementById("milkNumber");
    var milkUp = document.getElementById("milkUp");


    coffeDown.addEventListener("click", function () {
        var n = Number(coffeNumber.textContent);
        if (n > 0) {
            coffeNumber.textContent = n - 1;
        }
    });

    coffeeUp.addEventListener("click", function () {
        var n = Number(coffeNumber.textContent);
        coffeNumber.textContent = n + 1;
    });

    milkDown.addEventListener("click", function () {
        var n = Number(milkNumber.textContent);
        if (n > 0) {
            milkNumber.textContent = n - 1;
        }
    });

    milkUp.addEventListener("click", function () {
        var n = Number(milkNumber.textContent);
        milkNumber.textContent = n + 1;
    });
}

function sendMail(element) {
    var sendMailFrom = element.parentElement.className

    if (sendMailFrom === 'mainFoodOrder') {
        var orderPerson = document.getElementById('orderPerson')
        var orderMenu = document.getElementById('orderMenu')
        var order = []
        var orderLines = orderMenu.querySelectorAll('.orderLine')
        var mailTo = toMail(orderPerson.textContent);

        orderLines.forEach(line => {
            var article = line.querySelector('#article').textContent
            var amound = line.querySelector('#counterNumber').textContent

            var line = article + ": " + amound

            order.push(line + '\n')
        })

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
        var body = "Kaffee: " + coffee + "\r\nMilch: " + milk +"\n"

        var secondaryText = "\n Diese waren für folgenden Anlass:"

        if (einsatz)  mailText = mainText + body + secondaryText + "\r\nVeranstaltung: Einsatz" + sign
        if (besprechung) mailText = mainText + body + secondaryText + "\r\nVeranstaltung: Besprechung (" + abteilungText + ")" + sign



        window.location.href = "mailto:" + MAIL_TO +
            "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(mailText)
    }
}

function setOrder() {
    var nameList = document.getElementById("nameList")

    nameList.addEventListener("click", function (event) {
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

    })
}

function loadHTMLonLoad() {
    console.log("Loading HTML ...")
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