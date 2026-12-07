// Printable scoresheet: fills the sheet preview from the form and prints it with CSS
// print styles (@page size A4 or Letter). Nothing is uploaded or stored.
const $ = (id) => document.getElementById(id);
const FIELDS = ["event", "date", "round", "board", "white", "black", "tc", "result"];

function rows(n) {
  const perCol = n / 2;
  let html = "";
  for (const start of [1, perCol + 1]) {
    html += `<table class="moves"><thead><tr><th class="n">#</th><th>White</th><th>Black</th></tr></thead><tbody>`;
    for (let i = start; i < start + perCol; i++) html += `<tr><td class="n">${i}</td><td></td><td></td></tr>`;
    html += `</tbody></table>`;
  }
  return html;
}

function render() {
  for (const f of FIELDS) $("s-" + f).textContent = $(f).value;
  const n = parseInt($("layout").value, 10);
  $("sheet-moves").innerHTML = rows(n);
  $("sheet").dataset.layout = n;
  $("page-size").textContent = `@page { size: ${$("paper").value}; margin: 10mm; }`;
}

FIELDS.concat(["layout", "paper"]).forEach((id) => $(id).addEventListener("input", render));
$("print").addEventListener("click", () => { render(); window.print(); });
render();
