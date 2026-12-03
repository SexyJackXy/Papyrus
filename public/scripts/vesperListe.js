var cookies = 'dienste_csv'
var MAIL_TO = 'Yannick.Pilz@heilbronn.de' // hier die Empfängeradresse eintragen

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

function sendMail() {
    var sendButton = document.getElementById("send")

    sendButton.addEventListener("click", function () {
        var coffee = Number(document.getElementById("coffeNumber").textContent)
        var milk = Number(document.getElementById("milkNumber").textContent)

        var subject = "Vesperliste"
        var body = "Kaffee: " + coffee + "\r\nMilch: " + milk

        window.location.href = "mailto:" + MAIL_TO +
            "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(body)
    })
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