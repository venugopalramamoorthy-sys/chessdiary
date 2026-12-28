// FIDE rating change calculator.
// Expected score uses FIDE's conversion table from rating difference D to scoring
// probability PD (not the logistic formula), with differences above 400 counted as 400.
// TODO(venu): verify TABLE, the 400-point rule and the rounding against the current
// FIDE Rating Regulations (FIDE Handbook, section B.02) before relying on this.

// [upper bound of |D|, PD for the higher-rated player]
const TABLE = [
  [3, .50], [10, .51], [17, .52], [25, .53], [32, .54], [39, .55], [46, .56], [53, .57], [61, .58], [68, .59],
  [76, .60], [83, .61], [91, .62], [98, .63], [106, .64], [113, .65], [121, .66], [129, .67], [137, .68], [145, .69],
  [153, .70], [162, .71], [170, .72], [179, .73], [188, .74], [197, .75], [206, .76], [215, .77], [225, .78], [235, .79],
  [245, .80], [256, .81], [267, .82], [278, .83], [290, .84], [302, .85], [315, .86], [328, .87], [344, .88], [357, .89],
  [374, .90], [391, .91], [411, .92], [432, .93], [456, .94], [484, .95], [517, .96], [559, .97], [619, .98], [735, .99],
];
const CAP = 400;

export function expectedScore(own, opp) {
  let d = own - opp;
  if (Math.abs(d) > CAP) d = Math.sign(d) * CAP;
  const abs = Math.abs(d);
  let pdHigh = 1;
  for (const [upper, pd] of TABLE) {
    if (abs <= upper) { pdHigh = pd; break; }
  }
  return d >= 0 ? pdHigh : +(1 - pdHigh).toFixed(2);
}

const $ = (id) => document.getElementById(id);

function addRow(opp = "", result = "1") {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input type="number" class="opp" min="1000" max="3000" inputmode="numeric" placeholder="e.g. 1850" aria-label="Opponent rating"></td>
    <td><select class="res" aria-label="Result">
      <option value="1">Win (1)</option><option value="0.5">Draw (½)</option><option value="0">Loss (0)</option>
    </select></td>
    <td class="pd"></td><td class="chg"></td>
    <td><button type="button" class="secondary del" aria-label="Remove game">✕</button></td>`;
  tr.querySelector(".opp").value = opp;
  tr.querySelector(".res").value = result;
  tr.querySelector(".del").addEventListener("click", () => { tr.remove(); calc(); });
  tr.querySelectorAll("input,select").forEach((el) => el.addEventListener("input", calc));
  $("games").appendChild(tr);
}

function fmt(x) { return (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(2); }

function calc() {
  const own = parseInt($("own").value, 10);
  const k = parseInt($("k").value, 10);
  let total = 0, score = 0, expected = 0, n = 0;
  for (const tr of $("games").rows) {
    const opp = parseInt(tr.querySelector(".opp").value, 10);
    const res = parseFloat(tr.querySelector(".res").value);
    const pdCell = tr.querySelector(".pd"), chgCell = tr.querySelector(".chg");
    if (!own || !opp) { pdCell.textContent = chgCell.textContent = ""; continue; }
    const pd = expectedScore(own, opp);
    const chg = (res - pd) * k;
    pdCell.textContent = pd.toFixed(2);
    chgCell.textContent = fmt(chg);
    total += chg; score += res; expected += pd; n++;
  }
  if (!own || !n) {
    $("result").innerHTML = "Enter your rating and at least one opponent's rating.";
    return;
  }
  $("result").innerHTML =
    `<strong>${n} game${n > 1 ? "s" : ""}: scored ${score} against an expected ${expected.toFixed(2)}.</strong><br>` +
    `Rating change: <strong>${fmt(total)}</strong> (K = ${k}), which rounds to <strong>${Math.round(total) > 0 ? "+" : Math.round(total) < 0 ? "−" : ""}${Math.abs(Math.round(total))}</strong>. ` +
    `New rating ≈ <strong>${own + Math.round(total)}</strong>.`;
}

$("own").addEventListener("input", calc);
$("k").addEventListener("input", calc);
$("add").addEventListener("click", () => { addRow(); calc(); });
for (let i = 0; i < 3; i++) addRow();
calc();
