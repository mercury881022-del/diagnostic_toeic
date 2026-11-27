const parts = [
  ["listening", 1, 1, 3], ["listening", 2, 4, 14],
  ["listening", 3, 15, 35], ["listening", 4, 36, 50],
  ["reading", 5, 1, 15], ["reading", 6, 16, 23], ["reading", 7, 24, 50]
];
const readingLimit = 35 * 60 * 1000;
const player = byId("player");
let running = false;
let visitStart = null;

function currentQuestion() {
  return state.position[section];
}

function elapsed(key, number) {
  return state.times[key][number] || 0;
}

function checkpoint() {
  if (visitStart === null) return;
  const now = performance.now();
  const number = currentQuestion();
  state.times[section][number] = elapsed(section, number) + now - visitStart;
  visitStart = now;
  save();
}

function sumTimes(key, first = 1, last = 50) {
  let sum = 0;
  for (let number = first; number <= last; number++) sum += elapsed(key, number);
  return sum;
}

function clock(ms) {
  const seconds = Math.floor(Math.abs(ms) / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
    String(seconds % 60).padStart(2, "0");
}

function updateClock() {
  const total = sumTimes(section);
  if (section === "reading") {
    const overtime = total >= readingLimit;
    byId("clock").textContent = overtime
      ? "閱讀超時 +" + clock(total - readingLimit)
      : "閱讀剩餘 " + clock(Math.ceil((readingLimit - total) / 1000) * 1000);
  } else {
    byId("clock").textContent = "聽力已用 " + clock(total);
  }
  byId("questionClock").textContent = "本題 " + clock(elapsed(section, currentQuestion()));
  byId("start").textContent = running ? "暫停計時" : total ? "繼續計時" : "開始計時";
}

function startTiming() {
  running = true;
  if (!document.hidden && visitStart === null) visitStart = performance.now();
  updateClock();
}

function pauseTiming() {
  checkpoint();
  running = false;
  visitStart = null;
  updateClock();
}

function go(number) {
  const previousPassage = byId("passages").dataset.passage;
  checkpoint();
  state.position[section] = number;
  save();
  byId("review").hidden = true;
  render();
  const sharedPassage = !byId("passages").hidden && byId("passages").dataset.passage === previousPassage;
  byId("range").focus({preventScroll:true});
  (sharedPassage ? byId("answerRows") : byId("range")).scrollIntoView({block:"start"});
}

function render() {
  const number = currentQuestion();
  const [id] = pages[section].find(([, start, end]) => start <= number && number <= end);
  const [, part, first, last] = parts.find(([key, , from, to]) => key === section && from <= number && number <= to);
  byId("listeningControls").hidden = section !== "listening";
  switchers.forEach(button => button.setAttribute("aria-pressed", button.dataset.section === section));
  renderProgress();

  const jumpLabel = element("label", "跳到 ");
  const jump = element("select");
  jump.id = "questionJump";
  jumpLabel.htmlFor = jump.id;
  for (const [key, partNumber, start, end] of parts) {
    if (key !== section) continue;
    const group = element("optgroup");
    group.label = "Part " + partNumber;
    for (let n = start; n <= end; n++) {
      const option = element("option", "第 " + n + " 題" + (state[section][n] ? " ✓" : ""));
      option.value = n;
      option.selected = number === n;
      group.append(option);
    }
    jump.append(group);
  }
  jump.onchange = () => go(Number(jump.value));
  byId("pager").replaceChildren(jumpLabel, jump);
  const range = byId("range");
  range.tabIndex = -1;
  range.textContent = "Part " + part + " · 第 " + number + " 題";
  byId("hint").textContent = "本 Part 第 " + first + "–" + last + " 題";
  const reading = byId("passages");
  // Keep a shared passage at its current desktop scroll position across related questions.
  if (reading.dataset.passage !== String(id)) {
    reading.replaceChildren();
    renderPassages(id, reading);
    reading.dataset.passage = id;
  }
  reading.hidden = !reading.childElementCount;
  byId("backToPassage").hidden = reading.hidden;
  byId("examLayout").classList.toggle("with-passages", !reading.hidden);
  byId("answerRows").replaceChildren(byId("backToPassage"), renderQuestion(number));
  byId("previous").disabled = number === 1;
  byId("next").textContent = number === 50 ? "結束本區並查看時間表" : "下一題";
  updateClock();
}

function passageWords(id) {
  const text = (passages[id] || []).map(([, body]) => body).join(" ");
  return (text.match(/[A-Za-z]+(?:[’'-][A-Za-z]+)*/g) || []).length;
}

function timedReadingGroups() {
  return pages.reading.flatMap(([id, first, last]) => {
    const words = passageWords(id);
    const ms = sumTimes("reading", first, last);
    return words && ms ? [{first, last, words, ms}] : [];
  });
}

function estimateWpm(words, ms) {
  return ms ? String(Math.round(words * 60000 / ms)) : "";
}

function timeRows() {
  const groups = timedReadingGroups();
  const summary = parts.map(([key, part, first, last]) => {
    const ms = sumTimes(key, first, last);
    let count = 0;
    for (let n = first; n <= last; n++) if (elapsed(key, n) > 0) count++;
    const relevant = key === "reading" ? groups.filter(group => group.first >= first && group.last <= last) : [];
    const words = relevant.reduce((sum, group) => sum + group.words, 0);
    const readingMs = relevant.reduce((sum, group) => sum + group.ms, 0);
    return ["Part " + part, count, (ms / 1000).toFixed(1), count ? (ms / count / 1000).toFixed(1) : "", estimateWpm(words, readingMs)];
  });
  const details = parts.flatMap(([key, part, first, last]) => {
    return Array.from({length:last - first + 1}, (_, index) => {
      const number = first + index;
      const ms = elapsed(key, number);
      return [labels[key], part, number, state[key][number] || "", ms ? (ms / 1000).toFixed(1) : ""];
    });
  });
  return [
    ["測驗總計", ["聽力秒數","閱讀秒數","閱讀超時秒數","閱讀估計 WPM"], [[
      (sumTimes("listening") / 1000).toFixed(1),
      (sumTimes("reading") / 1000).toFixed(1),
      (Math.max(0, sumTimes("reading") - readingLimit) / 1000).toFixed(1),
      estimateWpm(groups.reduce((sum,g)=>sum+g.words,0), groups.reduce((sum,g)=>sum+g.ms,0))
    ]]],
    ["各 Part", ["Part","有計時題數","總秒數","平均秒／題","估計 WPM"], summary],
    ["閱讀題組", ["題組","文章字數","總秒數","估計 WPM"], groups.map(g=>[
      g.first + "–" + g.last, g.words, (g.ms / 1000).toFixed(1), estimateWpm(g.words, g.ms)
    ])],
    ["逐題明細", ["區段","Part","題號","作答","累計秒數"], details]
  ];
}

function showReview() {
  pauseTiming();
  player.pause();
  fillSheet("reviewGrid");
  const times = byId("times");
  times.replaceChildren();
  for (const [title, columns, rows] of timeRows()) {
    const table = element("table");
    const header = table.createTHead().insertRow();
    for (const column of columns) {
      const heading = element("th", column);
      heading.scope = "col";
      header.append(heading);
    }
    const body = table.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      for (const value of values) row.insertCell().textContent = value;
    }
    times.append(element("h3", title), table);
  }
  byId("review").hidden = false;
  byId("review").scrollIntoView();
}

switchers.forEach(button => button.onclick = () => {
  if (section === button.dataset.section) return;
  pauseTiming();
  player.pause();
  section = button.dataset.section;
  state.section = section;
  save();
  byId("review").hidden = true;
  render();
});
byId("start").onclick = () => {
  if (running) {
    player.pause();
    pauseTiming();
  } else {
    byId("review").hidden = true;
    startTiming();
  }
};
byId("restart").onclick = () => {
  if (!window.confirm("清除" + labels[section] + "區的全部計時紀錄並重新開始？已選答案會保留。")) return;
  visitStart = null;
  state.times[section] = {};
  save();
  byId("review").hidden = true;
  startTiming();
};
byId("backToPassage").onclick = () => byId("passages").scrollIntoView({block:"start"});
byId("previous").onclick = () => go(currentQuestion() - 1);
byId("next").onclick = () => currentQuestion() === 50 ? showReview() : go(currentQuestion() + 1);
byId("reviewButton").onclick = showReview;
byId("printButton").onclick = () => {fillSheet("printGrid"); window.print();};
window.addEventListener("beforeprint", () => fillSheet("printGrid"));
byId("exportTimes").onclick = () => {
  const csv = timeRows().flatMap(([title, cols, rows]) => [[title],cols,...rows,[]])
    .map(row => row.map(value => '"' + String(value).replaceAll('"','""') + '"').join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], {type:"text/csv;charset=utf-8"}));
  const link = element("a");
  link.href = url;
  link.download = "TOEIC-timing.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
player.addEventListener("play", () => {
  if (section === "listening") {
    byId("review").hidden = true;
    startTiming();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    checkpoint();
    visitStart = null;
  } else if (running) {
    visitStart = performance.now();
  }
});
window.addEventListener("pagehide", () => {
  checkpoint();
  visitStart = null;
});
setInterval(() => {checkpoint(); updateClock();}, 500);
render();
