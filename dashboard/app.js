const data = window.FAST_DATA;
const funding = data.funding;
const layoutBase = {
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(0,0,0,0)",
  margin: { l: 48, r: 16, t: 10, b: 48 },
  font: { family: '"Golos Text", sans-serif', color: "#002C46", size: 12 },
  showlegend: false,
  hovermode: "closest",
  hoverlabel: {
    bgcolor: "rgba(0,0,0,0)",
    bordercolor: "rgba(0,0,0,0)",
    font: { size: 1, color: "rgba(0,0,0,0)" },
  },
};
const config = { responsive: true, displayModeBar: false };
const cameraIcon = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 4h6l1.2 2H20a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.8L9 4zm3 4.2a4.3 4.3 0 1 0 0 8.6 4.3 4.3 0 0 0 0-8.6zm0 1.8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z"/></svg>`;
const chartPalette = ["#087DC3", "#466137", "#D08F37", "#B15158", "#645340", "#124C6D", "#636C74", "#ABCADD", "#1D1B18"];
const healthColors = {
  "Health systems": "#645340",
  Nutrition: "#D08F37",
  "Infectious disease control": "#B15158",
  Malaria: "#087DC3",
  "HIV and other STIs": "#124C6D",
  "Reproductive health": "#ABCADD",
  Tuberculosis: "#466137",
  "Basic health care": "#636C74",
  "NCDs and mental health": "#1D1B18",
  Other: "#D9D9D9",
};
const ceColors = {
  "HIV/AIDS": "#636C74",
  Immunization: "#124C6D",
  Malaria: "#087DC3",
  "Maternal & Child Health": "#B15158",
  Nutrition: "#D08F37",
  "Reproductive Health": "#ABCADD",
  "TB/HIV": "#466137",
};

function mixHex(hex, target, amount) {
  const read = (value) => [1, 3, 5].map((start) => parseInt(value.slice(start, start + 2), 16));
  const [a, b] = [read(hex), read(target)];
  return `#${a.map((channel, index) => Math.round(channel + (b[index] - channel) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function colorAt(index) {
  const base = chartPalette[index % chartPalette.length];
  const step = Math.floor(index / chartPalette.length);
  if (!step) return base;
  return mixHex(base, step % 2 ? "#ffffff" : "#1D1B18", 0.4);
}

function colorFor(name, index) {
  return name === "Other" || String(name).startsWith("Other") ? healthColors.Other : colorAt(index);
}
let lang = "en";

function t(key, vars) {
  const pack = window.FAST_I18N[lang] || window.FAST_I18N.en;
  let text = pack[key] || window.FAST_I18N.en[key] || key;
  if (vars) {
    Object.entries(vars).forEach(([name, value]) => {
      text = text.replaceAll(`{${name}}`, value);
    });
  }
  return text;
}

function tr(name) {
  return (window.FAST_NAMES[lang] && window.FAST_NAMES[lang][name]) || name;
}

function yearLabels() {
  return funding.year_labels.map((label) => (label === "2026 to date" ? t("y2026") : label));
}

function applyText() {
  document.documentElement.lang = lang === "fr" ? "fr" : "en";
  document.title = `FAST DRC — ${t("brand")}`;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  const stamp = document.getElementById("update-pill");
  const refreshed = (funding.coverage && funding.coverage.pulled) || funding.updated || "";
  if (stamp) stamp.textContent = t("updated", { date: formatDate(refreshed) });
  homeFigures();
}

function homeFigures() {
  const today = todayStamp();
  const priorDay = priorStamp(today);
  const active = activeTotals();
  const prior = activeOn(priorDay);
  const commitDelta = active.commitment - prior.commitment;
  const outflowDelta = active.outflow - prior.outflow;
  const year = document.getElementById("use-1");
  const activeLine = document.getElementById("use-2");
  const lede = document.getElementById("ask-lede");
  if (year) {
    year.textContent = t("use_1_b", {
      commit: money(Math.abs(commitDelta)),
      commitDir: commitDelta >= 0 ? t("dir_above") : t("dir_below"),
      outflow: money(Math.abs(outflowDelta)),
      outflowDir: outflowDelta >= 0 ? t("dir_above") : t("dir_below"),
      date: formatDate(priorDay),
    });
  }
  if (activeLine) {
    activeLine.textContent = t("use_2_b", {
      commit: money(active.commitment),
      spent: money(active.outflow),
      left: money(Math.max(active.commitment - active.outflow, 0)),
    });
  }
  if (lede) lede.textContent = t("ask_lede", { date: formatDate(figureAsOf()) });
}

function money(value, signed) {
  const amount = Number(value) || 0;
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const sign = negative ? "−" : (signed && amount > 0 ? "+" : "");
  if (abs > 0 && abs < 0.5) {
    const thousands = Math.round(abs * 1000);
    if (thousands === 0) return `${sign}<$1k`;
    return `${sign}$${thousands.toLocaleString("en-US")}k`;
  }
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}m`;
}

function cleanTitle(text) {
  return String(text)
    .replace(/\s*\(\d{1,2}-[A-Za-z]{3}-\d{4}(?:\s*-\s*\d{1,2}-[A-Za-z]{3}-\d{4})?\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function wrapLabel(text, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = "";
  words.forEach((word) => {
    const trial = current ? `${current} ${word}` : word;
    if (current && trial.length > width) {
      lines.push(current);
      current = word;
    } else {
      current = trial;
    }
  });
  if (current) lines.push(current);
  return lines.join("<br>");
}

function chartFilename(el) {
  const block = el.closest(".chart-block");
  const year = block ? block.querySelector(".year-pill")?.textContent.trim() : "";
  const heading = el.closest("article, dialog, .ce-row")?.querySelector("h2, h3")?.textContent.trim() || el.id;
  const raw = [heading, year].filter(Boolean).join(" ");
  const slug = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `fast-drc-${slug || "chart"}`;
}

function downloadName(filename) {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}-${filename}`;
}

function legendItems(key) {
  if (!key || !key.classList.contains("key")) return [];
  return [...key.querySelectorAll("span")].map((span) => {
    const mark = span.querySelector("i");
    const line = Boolean(mark && mark.classList.contains("line"));
    const color = line
      ? (mark.style.getPropertyValue("--swatch").trim() || "#002C46")
      : ((mark && (mark.style.backgroundColor || mark.style.background)) || "#002C46");
    return { line, dash: mark ? mark.dataset.dash || "" : "", color, label: span.textContent.trim() };
  }).filter((item) => item.label);
}

function legendRows(items, width) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = "12px Golos Text, sans-serif";
  const gap = 14;
  const rows = [];
  let row = [];
  let used = 0;
  items.forEach((item) => {
    const w = (item.line ? 22 : 8) + 6 + ctx.measureText(item.label).width;
    const add = (row.length ? gap : 0) + w;
    if (row.length && used + add > width - 16) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push({ item, w });
    used += (row.length > 1 ? gap : 0) + w;
  });
  if (row.length) rows.push(row);
  return rows;
}

function paintLegend(ctx, rows, width, top) {
  const gap = 14;
  const rowH = 18;
  ctx.font = "12px Golos Text, sans-serif";
  ctx.textBaseline = "middle";
  rows.forEach((line, index) => {
    const total = line.reduce((sum, part, partIndex) => sum + part.w + (partIndex ? gap : 0), 0);
    let x = Math.max(8, (width - total) / 2);
    const y = top + 10 + index * rowH + rowH / 2;
    line.forEach((part) => {
      const item = part.item;
      if (item.line) {
        ctx.save();
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2;
        if (item.dash === "dash") ctx.setLineDash([3, 3]);
        else if (item.dash === "longdash") ctx.setLineDash([9, 4]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 22, y);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(x + 4, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#668090";
      ctx.fillText(item.label, x + (item.line ? 28 : 14), y);
      x += part.w + gap;
    });
  });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("chart image"));
    image.src = url;
  });
}

async function savePng(el) {
  const items = legendItems(el.nextElementSibling);
  let image;
  let width;
  let height;
  if (el.data) {
    width = Math.max(1, Math.round(el.clientWidth));
    height = Math.max(1, Math.round(el.clientHeight));
    image = await loadImage(await Plotly.toImage(el, { format: "png", width, height, scale: 2 }));
  } else {
    const svg = el.querySelector("svg");
    if (!svg) return;
    const box = svg.viewBox && svg.viewBox.baseVal;
    width = Math.max(1, Math.round(box && box.width ? box.width : el.clientWidth));
    height = Math.max(1, Math.round(box && box.height ? box.height : el.clientHeight));
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(width * 2));
    clone.setAttribute("height", String(height * 2));
    image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`);
  }
  const rows = legendRows(items, width);
  const legendHeight = rows.length ? 16 + rows.length * 18 : 0;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = (height + legendHeight) * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height + legendHeight);
  ctx.drawImage(image, 0, 0, width, height);
  if (rows.length) paintLegend(ctx, rows, width, height);
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = downloadName(`${chartFilename(el)}.png`);
  link.click();
}

function attachDownload(el) {
  if (!el) return;
  let button = el.querySelector(":scope > .chart-save");
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "chart-save";
    button.innerHTML = cameraIcon;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      savePng(el);
    });
    el.appendChild(button);
  }
  button.title = t("download_png");
  button.setAttribute("aria-label", t("download_png"));
}

function draw(id, traces, extra) {
  const hint = (extra && extra.hint) || { unit: "usd", digits: 0 };
  const layout = { ...layoutBase, ...(extra || {}) };
  delete layout.hint;
  if (hint.closest) layout.hovermode = "closest";
  else armSpikes(layout, traces);
  traces.forEach((trace) => {
    if (trace.hoverinfo !== "skip") trace.hoverinfo = "none";
  });
  const el = document.getElementById(id);
  Plotly.newPlot(el, traces, layout, config);
  attachDownload(el);
  if (el.removeAllListeners) {
    el.removeAllListeners("plotly_hover");
    el.removeAllListeners("plotly_unhover");
  }
  el.on("plotly_hover", (event) => renderHover(event, hint));
  el.on("plotly_unhover", () => {
    const card = document.getElementById("hover-card");
    if (card && card.matches(":hover")) return;
    hideHover();
  });
}

function armSpikes(layout, traces) {
  const horizontal = traces.some((trace) => trace.orientation === "h");
  const across = horizontal ? "yaxis" : "xaxis";
  const other = horizontal ? "xaxis" : "yaxis";
  layout.hovermode = horizontal ? "y" : "x";
  layout.spikedistance = -1;
  layout[across] = {
    ...(layout[across] || {}),
    showspikes: true,
    spikemode: "across",
    spikesnap: "data",
    spikethickness: 1,
    spikecolor: "#8A93A0",
    spikedash: "dash",
  };
  layout[other] = {
    ...(layout[other] || {}),
    showspikes: false,
  };
}

let hoverTimer = 0;

function cancelHide() {
  clearTimeout(hoverTimer);
}

function scheduleHide() {
  cancelHide();
  hoverTimer = setTimeout(() => {
    const card = document.getElementById("hover-card");
    if (card && card.matches(":hover")) return;
    hideHover();
  }, 280);
}

function hoverCard() {
  let card = document.getElementById("hover-card");
  if (!card) {
    card = document.createElement("div");
    card.id = "hover-card";
    card.hidden = true;
    card.addEventListener("mouseenter", cancelHide);
    card.addEventListener("mouseleave", hideHover);
    document.body.appendChild(card);
  }
  return card;
}

function hideHover() {
  const card = document.getElementById("hover-card");
  if (!card) return;
  card.hidden = true;
  if (card.parentElement && card.parentElement !== document.body) document.body.appendChild(card);
}

function seriesColor(point) {
  const marker = point.fullData.marker || {};
  const line = point.fullData.line || {};
  const color = marker.color || line.color || "#002C46";
  return Array.isArray(color) ? color[point.pointNumber] || color[0] : color;
}

function hoverAmount(value) {
  return money(value);
}

function dollars(value) {
  const amount = Math.round(Number(value) || 0);
  if (amount === 0) return "<$1";
  const negative = amount < 0;
  const abs = Math.abs(amount).toLocaleString("en-US");
  return `${negative ? "−" : ""}$${abs}`;
}

function flowType(code) {
  if (code === "1") return t("gloss_incoming");
  if (code === "3") return t("gloss_disbursement");
  if (code === "4") return t("gloss_expenditure");
  return code || "";
}

function formatHoverX(point) {
  const horizontal = point.fullData.orientation === "h";
  const raw = horizontal ? point.y : point.x;
  if (typeof raw === "number" && raw > 1e11) {
    return new Date(raw).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  if (typeof raw === "string" && /^\d{4}-\d{2}/.test(raw)) {
    return new Date(`${raw.slice(0, 10)}T00:00:00Z`).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  return raw == null ? "" : String(raw);
}

function formatHoverValue(point, hint) {
  if (hint.unit === "cdf") return String(point.customdata);
  const value = point.fullData.orientation === "h" ? point.x : point.y;
  if (hint.unit === "pct") return `${Number(value).toFixed(1)}%`;
  if (hint.unit === "count") return Number(value).toLocaleString("en-US");
  return hoverAmount(Number(value));
}

function placeHover(card, event) {
  const dialog = document.querySelector("dialog[open]");
  const layer = dialog || document.body;
  if (card.parentElement !== layer) layer.appendChild(card);
  card.hidden = false;
  const pad = 14;
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const left = event.clientX + pad + width > window.innerWidth - 8 ? event.clientX - width - pad : event.clientX + pad;
  const top = event.clientY + pad + height > window.innerHeight - 8 ? event.clientY - height - pad : event.clientY + pad;
  card.style.left = `${Math.max(8, left)}px`;
  card.style.top = `${Math.max(8, top)}px`;
  card.style.pointerEvents = card.querySelector(".other-list") ? "auto" : "none";
}

function unpackMembers(packed) {
  return String(packed || "").split("\u001e").filter(Boolean).map((item) => {
    const [name, amount] = item.split("\u001f");
    return { name, amount: Number(amount) };
  });
}

function otherList(members, group, heading) {
  if (!members || !members.length) return "";
  const rows = members.map((item) => (
    `<div class="hover-row"><i style="background:#D9D9D9"></i><span>${xml(tr(item.name))}</span><b>${xml(hoverAmount(item.amount))}</b></div>`
  )).join("");
  const title = t(heading || "other_includes", { name: tr(group || "Other") });
  return `<div class="other-list"><div class="hover-when">${xml(title)}</div>${rows}</div>`;
}

function renderHover(event, hint) {
  const points = event.points.filter((point) => point.fullData.hoverinfo !== "skip" && point.data.hoverinfo !== "skip");
  if (!points.length) return;
  const card = hoverCard();
  if (hint.unit === "timeline") {
    const row = points[0].customdata;
    card.innerHTML = `<div class="hover-title">${xml(row[0])}</div><div class="hover-when">${xml(row[1])} – ${xml(row[2])}</div><div class="hover-row"><i style="background:${row[6] || "#D9D9D9"}"></i><span>${xml(row[5] || "")}</span></div><div class="hover-row plain"><span>${t("commitments")}</span><b>${xml(row[3])}</b></div><div class="hover-row plain"><span>${t("outflow")}</span><b>${xml(row[4])}</b></div>`;
  } else if (hint.unit === "bubble") {
    const row = points[0].customdata;
    const members = row[0] === tr("Other") ? otherList(unpackMembers(row[5]), "Other") : "";
    card.innerHTML = `<div class="hover-title">${xml(row[0])}</div><div class="hover-when">${xml(row[1])}</div><div class="hover-row"><i style="background:${row[4]}"></i><span>${t("bubble_amount")}</span><b>${xml(row[2])}</b></div><div class="hover-row"><i style="background:rgba(0,44,70,0.18)"></i><span>${t("bubble_share")}</span><b>${xml(row[3])}</b></div>${members}`;
  } else if (hint.unit === "donut") {
    const raw = points[0].customdata;
    const row = String(Array.isArray(raw) ? raw[0] : raw).split("\u001f");
    const extra = row[4] ? `<div class="hover-when">${xml(row[4])}</div>` : "";
    card.innerHTML = `<div class="hover-title">${xml(row[1])}</div><div class="hover-when">${xml(row[0])}</div><div class="hover-row"><i style="background:${row[5]}"></i><span>${t("bubble_amount")}</span><b>${xml(row[2])}</b></div><div class="hover-row"><i style="background:rgba(0,44,70,0.18)"></i><span>${t("donut_share")}</span><b>${xml(row[3])}</b></div>${extra}`;
  } else if (hint.unit === "study") {
    card.innerHTML = points[0].text;
  } else {
    const rank = hint.order || [t("commitments"), t("disbursements"), t("expenditures"), t("outflow")];
    points.sort((a, b) => {
      const left = rank.indexOf(a.fullData.name);
      const right = rank.indexOf(b.fullData.name);
      return (left < 0 ? 99 : left) - (right < 0 ? 99 : right);
    });
    const when = formatHoverX(points[0]);
    const rows = points.map((point) => (
      `<div class="hover-row"><i style="background:${seriesColor(point)}"></i><span>${xml(point.fullData.name || "")}</span><b>${xml(formatHoverValue(point, hint))}</b></div>`
    )).join("");
    const otherPoint = points.find((point) => point.data.meta === "Other" && point.customdata);
    const members = otherPoint ? otherList(unpackMembers(otherPoint.customdata), "Other") : "";
    card.innerHTML = `${when ? `<div class="hover-when">${xml(when)}</div>` : ""}${rows}${members}`;
  }
  placeHover(card, event.event);
}

function setLegend(id, items) {
  const host = document.getElementById(id);
  if (!host) return;
  let key = host.nextElementSibling;
  if (!key || !key.classList.contains("key")) {
    key = document.createElement("div");
    key.className = "key";
    host.insertAdjacentElement("afterend", key);
  }
  key.replaceChildren(...items.map(([color, label, dash]) => {
    const item = document.createElement("span");
    const mark = document.createElement("i");
    if (dash) {
      mark.className = "line";
      mark.dataset.dash = dash;
      mark.style.setProperty("--swatch", color);
    } else {
      mark.style.background = color;
    }
    item.append(mark, document.createTextNode(label));
    return item;
  }));
}

function figureAsOf() {
  const coverage = funding.coverage || {};
  return coverage.latest_transaction || funding.updated || "";
}

function todayStamp() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatDate(iso) {
  const months = lang === "fr"
    ? ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
    : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return match ? `${Number(match[3])} ${months[Number(match[2]) - 1]} ${match[1]}` : (iso || "");
}

function packMembers(groups) {
  return (groups || []).map((year) => (year || []).map((item) => `${item.name}\u001f${item.amount}`).join("\u001e"));
}

function combinedMembers(groups) {
  const totals = new Map();
  (groups || []).forEach((year) => {
    (year || []).forEach((item) => totals.set(item.name, (totals.get(item.name) || 0) + item.amount));
  });
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount }));
}

function bindOtherHover(id, members) {
  const host = document.getElementById(id);
  const key = host && host.nextElementSibling;
  if (!key || !members || !members.length) return;
  const label = tr("Other");
  [...key.children].forEach((item) => {
    if (item.textContent !== label) return;
    item.classList.add("other-key");
    item.addEventListener("mouseenter", (event) => {
      cancelHide();
      const card = hoverCard();
      card.innerHTML = `<div class="hover-title">${xml(label)}</div>${otherList(members, "Other")}`;
      placeHover(card, event);
    });
    item.addEventListener("mouseleave", scheduleHide);
  });
}

function stacked(id, series) {
  draw(id, series.map((item, index) => ({
    type: "bar",
    name: tr(item.name),
    meta: item.name,
    x: yearLabels(),
    y: item.values,
    customdata: item.name === "Other" ? packMembers(item.members) : undefined,
    marker: { color: colorFor(item.name, index) },
    hovertemplate: "%{x}<br>%{fullData.name}: $%{y:.0f}m<extra></extra>",
  })), {
    barmode: "stack",
    margin: { l: 48, r: 16, t: 8, b: 48 },
    xaxis: { type: "category" },
    yaxis: {
      title: t("usd_m"),
      range: [0, 1230],
      rangemode: "tozero",
      tickmode: "array",
      tickvals: [0, 200, 400, 600, 800, 1000, 1200],
      showgrid: true,
      gridcolor: "rgba(0, 44, 70, 0.12)",
    },
  });
  setLegend(id, series.map((item, index) => [colorFor(item.name, index), tr(item.name)]));
  const other = series.find((item) => item.name === "Other");
  bindOtherHover(id, other ? combinedMembers(other.members) : []);
}

function activeOn(day) {
  return (funding.active || []).reduce((sum, item) => {
    if (!(item.start && item.end && item.start <= day && day <= item.end)) return sum;
    sum.commitment += item.commitment || 0;
    sum.outflow += item.outflow || 0;
    return sum;
  }, { commitment: 0, outflow: 0 });
}

function activeTotals() {
  return activeOn(todayStamp());
}

function largestBilateral(day) {
  const ranked = bilateralRanks(day);
  return ranked[0] || { country: "", commitment: 0 };
}

function bilateralRanks(day) {
  const totals = new Map();
  (funding.active || []).forEach((item) => {
    if (!(item.bilateral && item.start && item.end && item.start <= day && day <= item.end)) return;
    item.bilateral.forEach((part) => {
      totals.set(part.country, (totals.get(part.country) || 0) + (part.commitment || 0));
    });
  });
  return [...totals.entries()]
    .map(([country, commitment]) => ({ country, commitment }))
    .filter((row) => row.commitment > 0)
    .sort((a, b) => b.commitment - a.commitment);
}

function countryBars(rows) {
  const shown = rows.slice(0, 5);
  const max = shown.length ? shown[0].commitment : 1;
  const marks = shown.map((row) => {
    const width = (row.commitment / max) * 100;
    return `<i class="kpi-bar" data-name="${xml(tr(row.country))}" data-value="${row.commitment}" style="width:${width.toFixed(1)}%"></i>`;
  }).join("");
  return `<div class="kpi-bars" role="img" aria-label="${xml(t("kpi_bilateral_kicker"))}">${marks}</div>`;
}

function addDays(iso, count) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return iso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setDate(date.getDate() + count);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function yearSeries(field) {
  const items = funding.active || [];
  const end = todayStamp();
  const points = [];
  let cursor = priorStamp(end);
  while (cursor && cursor <= end) {
    let value = 0;
    items.forEach((item) => {
      if (item.start && item.end && item.start <= cursor && cursor <= item.end) value += item[field] || 0;
    });
    points.push({ date: cursor, value });
    if (cursor === end) break;
    const next = addDays(cursor, 1);
    cursor = next > end ? end : next;
  }
  return points;
}

function axisLabel(iso) {
  const short = lang === "fr"
    ? ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
    : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return match ? `${short[Number(match[2]) - 1]} ${match[1]}` : "";
}

function trendline(points, color) {
  const values = points.map((point) => point.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const pad = (max - min) * 0.14 || Math.abs(max) * 0.04 || 1;
  min -= pad;
  max += pad;
  const coordinates = points.map((point, index) => {
    const x = points.length === 1 ? 50 : (index / (points.length - 1)) * 100;
    const y = 2 + ((max - point.value) / (max - min)) * 32;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
  const ticks = [points[0], points[Math.floor((points.length - 1) / 2)], points[points.length - 1]];
  const labels = ticks.map((point) => `<span>${xml(axisLabel(point.date))}</span>`).join("");
  return `<div class="kpi-trend"><svg viewBox="0 0 100 36" preserveAspectRatio="none" role="img"><polyline points="${coordinates}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" /></svg><div class="kpi-trend-axis">${labels}</div></div>`;
}

function sparkline(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * 96 + 2;
    const y = 28 - ((value - min) / (max - min || 1)) * 22;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return `<svg class="kpi-spark" viewBox="0 0 100 32" aria-hidden="true"><polyline points="${points}" fill="none" stroke="#087DC3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
}

function miniBars(values) {
  const max = Math.max(...values);
  const rects = values.map((value, index) => {
    const height = (value / max) * 26;
    const fill = index === values.length - 1 ? "#087DC3" : "#ABCADD";
    return `<rect x="${8 + index * 32}" y="${(30 - height).toFixed(1)}" width="16" height="${height.toFixed(1)}" rx="2" fill="${fill}" />`;
  }).join("");
  return `<svg class="kpi-spark" viewBox="0 0 100 32" aria-hidden="true">${rects}</svg>`;
}

function outflowDonors() {
  const rows = [];
  (funding.outflow_by_publisher || []).forEach((series) => {
    if (series.name === "Other") {
      ((series.members && series.members[2]) || []).forEach((item) => {
        if (item.amount > 0) rows.push({ name: item.name, value: item.amount });
      });
      return;
    }
    const value = (series.values && series.values[2]) || 0;
    if (value > 0) rows.push({ name: series.name, value });
  });
  rows.sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
  const top = rows.slice(0, 3);
  const share = top.reduce((sum, row) => sum + row.value, 0) / total;
  return { rows, top, share };
}

function circleOverlaps(x, y, radius, placed) {
  return placed.some((circle) => {
    const dx = circle.x - x;
    const dy = circle.y - y;
    const gap = radius + circle.r;
    return dx * dx + dy * dy < gap * gap - 0.05;
  });
}

function pairSeats(a, b, radius) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.01) return [];
  const reachA = a.r + radius;
  const reachB = b.r + radius;
  if (distance > reachA + reachB + 0.4 || distance < Math.abs(reachA - reachB) - 0.4) return [];
  const along = (reachA * reachA - reachB * reachB + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, reachA * reachA - along * along));
  const midX = a.x + (along * dx) / distance;
  const midY = a.y + (along * dy) / distance;
  const offsetX = (-dy * height) / distance;
  const offsetY = (dx * height) / distance;
  if (height < 0.05) return [{ x: midX, y: midY }];
  return [{ x: midX + offsetX, y: midY + offsetY }, { x: midX - offsetX, y: midY - offsetY }];
}

function packCircles(circles) {
  const placed = [];
  circles.forEach((circle) => {
    if (!placed.length) {
      placed.push({ ...circle, x: 0, y: 0 });
      return;
    }
    let best = null;
    const band = placed[0].r + 0.5;
    const consider = (point) => {
      if (Math.abs(point.y) + circle.r > band) return;
      if (circleOverlaps(point.x, point.y, circle.r, placed)) return;
      const dist = point.x * point.x + point.y * point.y * 4;
      if (!best || dist < best.dist) best = { x: point.x, y: point.y, dist };
    };
    for (let i = 0; i < placed.length; i += 1) {
      const other = placed[i];
      const reach = other.r + circle.r;
      consider({ x: other.x + reach, y: other.y });
      consider({ x: other.x - reach, y: other.y });
      for (let j = i + 1; j < placed.length; j += 1) pairSeats(placed[i], placed[j], circle.r).forEach(consider);
    }
    if (!best) {
      let x = circle.r;
      placed.forEach((item) => { x = Math.max(x, item.x + item.r + circle.r); });
      while (circleOverlaps(x, 0, circle.r, placed) && x < 2400) x += 1.5;
      best = { x, y: 0, dist: x * x };
    }
    placed.push({ ...circle, x: best ? best.x : 0, y: best ? best.y : 0 });
  });
  return placed;
}

function donorBubbles(rows, label) {
  const fills = ["#087DC3", "#466137", "#D08F37"];
  const max = rows.length ? rows[0].value : 1;
  const circles = rows.map((row, index) => ({
    name: row.name,
    value: row.value,
    r: Math.max(3.4, 34 * Math.sqrt(row.value / max)),
    fill: index < 3 ? fills[index] : "#8A93A0",
  }));
  const placed = packCircles(circles);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  placed.forEach((circle) => {
    minX = Math.min(minX, circle.x - circle.r);
    minY = Math.min(minY, circle.y - circle.r);
    maxX = Math.max(maxX, circle.x + circle.r);
    maxY = Math.max(maxY, circle.y + circle.r);
  });
  const pad = 1.5;
  const width = Math.max(maxX - minX + pad * 2, 1);
  const height = Math.max(maxY - minY + pad * 2, 1);
  const marks = placed.slice().sort((a, b) => a.r - b.r).map((circle) => {
    const label = `${tr(circle.name)} ${money(circle.value)}`;
    return `<circle cx="${(circle.x - minX + pad).toFixed(2)}" cy="${(circle.y - minY + pad).toFixed(2)}" r="${circle.r.toFixed(2)}" fill="${circle.fill}" stroke="#ffffff" stroke-width="1.1" data-name="${xml(tr(circle.name))}" data-value="${circle.value}"><title>${xml(label)}</title></circle>`;
  }).join("");
  return `<svg class="kpi-bubbles" viewBox="0 0 ${width.toFixed(1)} ${height.toFixed(1)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${xml(label)}">${marks}</svg>`;
}

function oxford(names) {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] || "";
  if (list.length === 2) return lang === "fr" ? `${list[0]} et ${list[1]}` : `${list[0]} and ${list[1]}`;
  const head = list.slice(0, -1).join(", ");
  const last = list[list.length - 1];
  return lang === "fr" ? `${head} et ${last}` : `${head}, and ${last}`;
}

function kpis() {
  const active = activeTotals();
  const priorDay = priorStamp(todayStamp());
  const priorActive = activeOn(priorDay);
  const activeDelta = active.commitment - priorActive.commitment;
  const outflowDelta = active.outflow - priorActive.outflow;
  const share = active.commitment > 0 ? Math.max(0, Math.min(active.outflow / active.commitment, 1)) : 0;
  const conc = outflowDonors();
  const concShare = `${(conc.share * 100).toFixed(1)}%`;
  const concNote = t("kpi_conc_note", { names: oxford(conc.top.map((row) => tr(row.name))) });
  const bilateral = largestBilateral(todayStamp());
  const countries = bilateralRanks(todayStamp());
  const commitSeries = yearSeries("commitment");
  const outflowSeries = yearSeries("outflow");
  const today = todayStamp();
  const open = openCommitments(today);
  const openSum = open.reduce((sum, item) => sum + item.commitment, 0) || 1;
  const expiring = grantRows("expire", today);
  const largest = grantRows("top", today);
  const expireSum = expiring.reduce((sum, item) => sum + item.commitment, 0);
  const largestSum = largest.reduce((sum, item) => sum + item.commitment, 0);
  const horizon = shiftStamp(today, 1);
  const grantCard = (kind, figure, kicker, detail) => `<div class="kpi kpi-link" data-grant="${kind}" role="button" tabindex="0"><b>${figure}</b><span class="kpi-kicker">${kicker}</span><span class="kpi-def">${detail}</span><span class="kpi-view">${t("kpi_grant_view")}</span></div>`;
  document.getElementById("kpis").innerHTML = [
    `<div class="kpi"><b>${money(active.commitment)}</b><span class="kpi-kicker">${t("kpi_active")}</span><span class="kpi-def">${t("kpi_active_def")}</span><div class="kpi-meter" role="img" aria-label="${xml(t("kpi_active"))}"><i style="width:${(share * 100).toFixed(1)}%"></i></div><span class="kpi-sub">${t("kpi_active_bar", { spent: money(active.outflow), left: money(Math.max(active.commitment - active.outflow, 0)) })}</span></div>`,
    `<div class="kpi"><b>${money(activeDelta, true)}</b><span class="kpi-kicker">${t(activeDelta < 0 ? "kpi_c_down" : "kpi_c_up")}</span><span class="kpi-def">${t("kpi_c_def", { date: formatDate(priorDay) })}</span>${trendline(commitSeries, "#087DC3")}</div>`,
    `<div class="kpi"><b>${money(outflowDelta, true)}</b><span class="kpi-kicker">${t(outflowDelta < 0 ? "kpi_o_down" : "kpi_o_up")}</span><span class="kpi-def">${t("kpi_o_def", { date: formatDate(priorDay) })}</span>${trendline(outflowSeries, "#4A5568")}</div>`,
  ].join("");
  document.getElementById("kpis-more").innerHTML = [
    `<div class="kpi"><b>${concShare}</b><span class="kpi-kicker">${t("kpi_conc_kicker")}</span><span class="kpi-def">${concNote}</span>${donorBubbles(conc.rows, concNote)}</div>`,
    `<div class="kpi"><b>${xml(tr(bilateral.country))}</b><span class="kpi-kicker">${t("kpi_bilateral_kicker")}</span><span class="kpi-def">${t("kpi_bilateral_note", { amount: money(bilateral.commitment) })}</span>${countryBars(countries)}</div>`,
    grantCard("expire", `${(expireSum / openSum * 100).toFixed(1)}%`, t("kpi_expire_kicker"), t("kpi_expire_detail", { amount: money(expireSum), date: formatDate(horizon) })),
    grantCard("top", `${(largestSum / openSum * 100).toFixed(1)}%`, t("kpi_top_kicker"), t("kpi_top_detail", { name: xml(tr((largest[0] && largest[0].donor) || "") || t("grant_untitled")), amount: money(largest[0] ? largest[0].commitment : 0) })),
  ].join("");
  document.querySelectorAll("#kpis .kpi-trend").forEach((node, index) => {
    const points = index === 0 ? commitSeries : outflowSeries;
    const svg = node.querySelector("svg");
    const show = (event) => {
      const rect = svg.getBoundingClientRect();
      const ratio = rect.width ? (event.clientX - rect.left) / rect.width : 0;
      const point = points[Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))))];
      const card = hoverCard();
      card.innerHTML = `<div class="hover-row plain"><span>${xml(formatDate(point.date))}</span><b>${xml(money(point.value))}</b></div>`;
      placeHover(card, event);
    };
    svg.addEventListener("mouseenter", show);
    svg.addEventListener("mousemove", show);
    svg.addEventListener("mouseleave", hideHover);
  });
  document.querySelectorAll("#kpis-more .kpi-bar").forEach((bar) => {
    const showBar = (event) => {
      const card = hoverCard();
      card.innerHTML = `<div class="hover-row plain"><span>${xml(bar.dataset.name)}</span><b>${xml(money(bar.dataset.value))}</b></div>`;
      placeHover(card, event);
    };
    bar.addEventListener("mouseenter", showBar);
    bar.addEventListener("mousemove", showBar);
    bar.addEventListener("mouseleave", hideHover);
  });
  document.querySelectorAll("#kpis-more .kpi-link").forEach((card) => {
    const open = () => openGrantList(card.dataset.grant);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      open();
    });
  });
  const meter = document.querySelector(".kpi-meter");
  if (!meter) return;
  const show = (event) => {
    const card = hoverCard();
    card.innerHTML = `<div class="hover-row"><i style="background:#1D1B18"></i><span>${t("kpi_active_label")}</span><b>${xml(money(active.commitment))}</b></div><div class="hover-row"><i style="background:#087DC3"></i><span>${t("kpi_gone")}</span><b>${xml(money(active.outflow))}</b></div><div class="hover-row"><i style="background:#645340"></i><span>${t("kpi_outstanding")}</span><b>${xml(money(Math.max(active.commitment - active.outflow, 0)))}</b></div>`;
    placeHover(card, event);
  };
  meter.addEventListener("mouseenter", show);
  meter.addEventListener("mousemove", show);
  meter.addEventListener("mouseleave", hideHover);
  document.querySelectorAll("#kpis-more .kpi-bubbles circle").forEach((circle) => {
    const showBubble = (event) => {
      const card = hoverCard();
      card.innerHTML = `<div class="hover-row"><i style="background:${circle.getAttribute("fill")}"></i><span>${xml(circle.dataset.name)}</span><b>${xml(money(circle.dataset.value))}</b></div>`;
      placeHover(card, event);
    };
    circle.addEventListener("mouseenter", showBubble);
    circle.addEventListener("mousemove", showBubble);
    circle.addEventListener("mouseleave", hideHover);
  });
}

function drawMonthly(id, months, includeGross) {
  const x = funding.months.map((month) => `${month}-01`);
  const line = (name, values, color, width, dash) => ({
    type: "scatter",
    mode: "lines",
    name,
    x,
    y: values,
    line: { color, width, dash: dash || "solid", shape: "spline", smoothing: 0.65 },
  });
  const traces = [
    line(t("disbursements"), months.disbursement, "#8A93A0", 1.25, "3px,3px"),
    line(t("expenditures"), months.expenditure, "#8A93A0", 1.25, "12px,5px"),
    line(t("outflow"), months.outflow, "#4A5568", 2.5),
  ];
  const legend = [];
  if (includeGross !== false && months.gross_commitment) {
    traces.push(line(t("gross_commitments"), months.gross_commitment, "#087DC3", 1.25, "6px,4px"));
    legend.push(["#087DC3", t("gross_commitments"), "dash"]);
  }
  traces.push(line(t("commitments"), months.commitment, "#087DC3", 2.5));
  legend.push(
    ["#087DC3", t("commitments")],
    ["#4A5568", t("outflow")],
    ["#8A93A0", t("disbursements"), "dash"],
    ["#8A93A0", t("expenditures"), "longdash"],
  );
  draw(id, traces, {
    margin: { l: 84, r: 28, t: 36, b: 64 },
    xaxis: { type: "date", tickformat: "%b %Y", dtick: "M6", ticklabelstandoff: 14, automargin: true },
    yaxis: { title: { text: t("usd_m"), standoff: 18 }, rangemode: "tozero", ticklabelstandoff: 14, automargin: true },
    shapes: [{
      type: "line",
      x0: "2025-01-01",
      x1: "2025-01-01",
      y0: 0,
      y1: 1,
      yref: "paper",
      line: { color: "#6E7787", width: 1, dash: "dot" },
    }],
    annotations: [{
      x: "2025-01-01",
      y: 1,
      yref: "paper",
      text: t("freeze_full"),
      showarrow: false,
      yanchor: "bottom",
      font: { size: 11, color: "#6E7787" },
    }],
    hint: { unit: "usd" },
  });
  setLegend(id, legend);
}

function totals() {
  drawMonthly("chart-totals", funding.monthly, false);
  const revision = funding.world_bank_commitment_revision_2025;
  document.getElementById("totals-note").textContent = t("note_totals", { rev: money(revision) });
}

function portionLayout(names) {
  return {
    barmode: "group",
    bargap: 0.42,
    margin: { l: 176, r: 28, t: 8, b: 46 },
    xaxis: { title: { text: t("usd_m"), standoff: 8 }, automargin: false, fixedrange: true },
    yaxis: {
      automargin: false,
      tickfont: { size: 12 },
      ticks: "",
      ticklabelstandoff: 14,
      categoryorder: "array",
      categoryarray: [...names].reverse(),
    },
  };
}

let portionRank = "outflow";

function portions() {
  ["2025", "2026"].forEach((year) => {
    const ranked = [...funding.disbursed_portion]
      .sort((a, b) => (b[portionRank][year] || 0) - (a[portionRank][year] || 0))
      .slice(0, 7);
    const names = ranked.map((item) => tr(item.name));
    draw(`chart-portion-${year}`, [
      {
        type: "bar",
        orientation: "h",
        name: t("outflow"),
        y: names,
        x: ranked.map((item) => item.outflow[year] || 0),
        marker: { color: "#4A5568", cornerradius: 8 },
        hovertemplate: "%{y}<br>" + t("outflow") + ": $%{x:.0f}m<extra></extra>",
      },
      {
        type: "bar",
        orientation: "h",
        name: t("commitments"),
        y: names,
        x: ranked.map((item) => item.commitment[year] || 0),
        marker: { color: "#087DC3", cornerradius: 8 },
        hovertemplate: "%{y}<br>" + t("commitments") + ": $%{x:.0f}m<extra></extra>",
      },
    ], portionLayout(names));
    setLegend(`chart-portion-${year}`, [["#087DC3", t("commitments")], ["#4A5568", t("outflow")]]);
  });
}

let flowYear = "2026";

function flowName(name) {
  if (name === "Other organisations" || name === "UNICEF allocations" || name === "US Fund for UNICEF") return "Other providers";
  return name;
}

function xml(text) {
  return String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

function drawFlow(links) {
  const incoming = new Map();
  const outgoing = new Map();
  links.forEach((link) => {
    outgoing.set(link.source, (outgoing.get(link.source) || 0) + link.value);
    incoming.set(link.target, (incoming.get(link.target) || 0) + link.value);
  });
  const names = [...new Set(links.flatMap((link) => [link.source, link.target]))];
  const columns = [[], [], []];
  names.forEach((name) => {
    const inn = incoming.get(name) || 0;
    const out = outgoing.get(name) || 0;
    columns[out > 0 && inn > 0 ? 1 : out > 0 ? 0 : 2].push(name);
  });
  const nodeValue = new Map(names.map((name) => [name, Math.max(incoming.get(name) || 0, outgoing.get(name) || 0)]));
  columns.forEach((column) => column.sort((a, b) => (nodeValue.get(b) || 0) - (nodeValue.get(a) || 0)));
  const minH = 22;
  const gap = 8;
  const baseH = 640;
  const scale = Math.min(...columns.map((column) => {
    const sum = column.reduce((total, name) => total + (nodeValue.get(name) || 0), 0);
    const room = baseH - gap * Math.max(column.length - 1, 0);
    return sum > 0 ? room / sum : room;
  }));
  const nodeW = 14;
  const labelOf = (name) => `${tr(name)}  ${money(nodeValue.get(name) || 0)}`;
  const probe = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const sample = document.createElementNS("http://www.w3.org/2000/svg", "text");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:absolute;left:-9999px;visibility:hidden";
  sample.setAttribute("font-size", "10");
  sample.setAttribute("font-family", "Golos Text, sans-serif");
  probe.appendChild(sample);
  document.body.appendChild(probe);
  const textWidth = (text) => {
    sample.textContent = text;
    return Math.ceil(sample.getComputedTextLength()) + 12;
  };
  const leftLabel = Math.max(8, ...columns[0].map((name) => textWidth(labelOf(name))));
  const rightLabel = Math.max(8, ...columns[2].map((name) => textWidth(labelOf(name))));
  const flowW = 240;
  const edge = 4;
  const labelGap = 8;
  const leftX = edge + leftLabel + labelGap;
  const midX = leftX + nodeW + flowW;
  const rightX = midX + nodeW + flowW;
  const width = rightX + nodeW + labelGap + rightLabel + edge;
  const placed = new Map();
  const columnHeights = columns.map((column) => {
    let y = 8;
    column.forEach((name) => {
      const h = Math.max((nodeValue.get(name) || 0) * scale, minH);
      const columnIndex = columns.indexOf(column);
      const x = [leftX, midX, rightX][columnIndex];
      placed.set(name, { x, y, h, w: nodeW, column: columnIndex });
      y += h + gap;
    });
    return y;
  });
  const height = Math.max(...columnHeights, 200);
  const colors = ["#1D1B18", "#636C74", "#087DC3"];
  const order = new Map();
  columns.forEach((column) => column.forEach((name, index) => order.set(name, index)));
  const sorted = [...links].sort((a, b) => (order.get(a.source) - order.get(b.source)) || (order.get(a.target) - order.get(b.target)));
  const outCursor = new Map();
  const inCursor = new Map();
  placed.forEach((box, name) => {
    outCursor.set(name, box.y);
    inCursor.set(name, box.y);
  });
  const ribbons = sorted.map((link) => {
    const source = placed.get(link.source);
    const target = placed.get(link.target);
    if (!source || !target) return "";
    const sh = (link.value / (outgoing.get(link.source) || link.value)) * source.h;
    const th = (link.value / (incoming.get(link.target) || link.value)) * target.h;
    const y1 = outCursor.get(link.source);
    const y2 = inCursor.get(link.target);
    outCursor.set(link.source, y1 + sh);
    inCursor.set(link.target, y2 + th);
    const x1 = source.x + source.w;
    const x2 = target.x;
    const mid = (x1 + x2) / 2;
    const title = `${tr(link.source)} → ${tr(link.target)}: ${money(link.value)}`;
    const fill = source.column === 0 ? "rgba(29,27,24,0.22)" : "rgba(8,125,195,0.28)";
    return `<path d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2} L ${x2} ${y2 + th} C ${mid} ${y2 + th}, ${mid} ${y1 + sh}, ${x1} ${y1 + sh} Z" fill="${fill}" stroke="transparent" stroke-width="12" data-tip="${xml(title)}"></path>`;
  }).join("");
  const nodes = [...placed.entries()].map(([name, box]) => {
    const label = box.column === 1 ? tr(name) : labelOf(name);
    const y = box.y + box.h / 2;
    const pandemic = name === "Ministry of Health";
    const fill = pandemic ? "#C42323" : box.column === 1 ? "#5C6770" : "#002C46";
    const nodeFill = pandemic ? "#B15158" : colors[box.column];
    const anchor = box.column === 0 ? "end" : "start";
    const x = box.column === 0 ? box.x - labelGap : box.x + box.w + labelGap;
    const labelW = textWidth(label);
    const chip = box.column === 1
      ? `<rect x="${x - 4}" y="${y - 9}" width="${labelW + 8}" height="18" rx="6" fill="#ffffff"></rect>`
      : "";
    const hitX = box.column === 0 ? x - labelW : box.x;
    const hitW = box.column === 0 ? box.x + box.w - hitX : x + labelW - box.x;
    const text = `${chip}<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="middle" fill="${fill}" font-size="10" font-family="Golos Text, sans-serif">${xml(label)}</text>`;
    return `<g data-tip="${xml(label)}" data-name="${xml(name)}"><rect x="${hitX}" y="${y - 11}" width="${Math.max(hitW, 8)}" height="22" fill="transparent"></rect><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="4" fill="${nodeFill}"></rect>${text}</g>`;
  }).join("");
  probe.remove();
  const host = document.getElementById("chart-flow");
  host.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${xml(t("h_flow"))}">${ribbons}${nodes}</svg>`;
  attachDownload(host);
  host.style.height = "auto";
  host.querySelectorAll("[data-tip]").forEach((node) => {
    node.addEventListener("mouseenter", (event) => {
      cancelHide();
      const card = hoverCard();
      const name = node.getAttribute("data-name") || "";
      const grouped = (funding.flow_other && funding.flow_other[flowYear] && funding.flow_other[flowYear][name]) || [];
      const heading = name === "Ministry of Health" || name === "Provincial divisions" ? "flow_parts" : "other_includes";
      const list = otherList(grouped, name, heading);
      card.innerHTML = `<div class="hover-title">${node.getAttribute("data-tip")}</div>${list}`;
      placeHover(card, event);
    });
    node.addEventListener("mouseleave", (event) => {
      const card = document.getElementById("hover-card");
      const next = event.relatedTarget;
      if (next && (next === node || node.contains(next))) return;
      if (card && next && (next === card || card.contains(next))) return;
      scheduleHide();
    });
    node.addEventListener("click", () => {
      hideHover();
      const name = node.getAttribute("data-name") || "";
      if (name) openFlowNode(name);
    });
  });
}

let flowSort = { key: "date", dir: "desc" };
let grantSort = { key: "commitment", dir: "desc" };

function grantSortValue(row, key) {
  if (key === "title") return row.title || t("grant_untitled");
  if (key === "donor") return tr(row.donor || "");
  if (key === "end") return row.end || "";
  return Number(row.commitment) || 0;
}

function renderGrantRows(rows) {
  const columns = [
    ["title", "grant_activity"],
    ["donor", "grant_donor"],
    ["end", "grant_end"],
    ["commitment", "grant_amount"],
  ];
  const direction = grantSort.dir === "asc" ? 1 : -1;
  const locale = lang === "fr" ? "fr" : "en";
  const ordered = [...rows].sort((a, b) => {
    const left = grantSortValue(a, grantSort.key);
    const right = grantSortValue(b, grantSort.key);
    if (typeof left === "number" && typeof right === "number") return (left - right) * direction;
    return String(left).localeCompare(String(right), locale, { sensitivity: "base" }) * direction;
  });
  const head = columns.map(([key, label]) => {
    const active = grantSort.key === key;
    const mark = active ? (grantSort.dir === "asc" ? " ↑" : " ↓") : "";
    const aria = active ? (grantSort.dir === "asc" ? "ascending" : "descending") : "none";
    return `<th data-sort="${key}" aria-sort="${aria}">${xml(t(label))}${mark}</th>`;
  }).join("");
  const body = ordered.map((row) => `<tr><td>${xml(row.title || t("grant_untitled"))}</td><td>${xml(tr(row.donor || ""))}</td><td>${xml(formatDate(row.end))}</td><td>${xml(money(row.commitment))}</td></tr>`).join("");
  const table = document.getElementById("grant-lines");
  table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  table.querySelectorAll("th").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.sort;
      if (grantSort.key === key) grantSort.dir = grantSort.dir === "asc" ? "desc" : "asc";
      else grantSort = { key, dir: key === "commitment" || key === "end" ? "desc" : "asc" };
      renderGrantRows(rows);
    });
  });
}

function openGrantList(kind) {
  const dialog = document.getElementById("grant-dialog");
  if (!dialog) return;
  const day = todayStamp();
  const rows = grantRows(kind, day);
  if (dialog.dataset.kind !== kind) grantSort = { key: "commitment", dir: "desc" };
  dialog.dataset.kind = kind;
  const horizon = formatDate(shiftStamp(day, 1));
  document.getElementById("grant-dialog-kicker").textContent = t("grant_kicker");
  document.getElementById("grant-dialog-title").textContent = t(kind === "top" ? "grant_top_title" : "grant_expire_title");
  document.getElementById("grant-dialog-note").textContent = t(kind === "top" ? "grant_top_note" : "grant_expire_note", {
    count: rows.length.toLocaleString(lang === "fr" ? "fr-FR" : "en-US"),
    date: horizon,
  });
  document.getElementById("grant-dialog-close").textContent = t("area_close");
  renderGrantRows(rows);
  if (!dialog.open) dialog.showModal();
}

function flowSortValue(line, key) {
  const [provider, recipient, code, date, amount] = line;
  if (key === "provider") return tr(provider);
  if (key === "recipient") return tr(recipient);
  if (key === "type") return flowType(code);
  if (key === "date") return date || "";
  return Number(amount) || 0;
}

function sortedFlowLines(lines) {
  const direction = flowSort.dir === "asc" ? 1 : -1;
  const locale = lang === "fr" ? "fr" : "en";
  return [...lines].sort((a, b) => {
    const left = flowSortValue(a, flowSort.key);
    const right = flowSortValue(b, flowSort.key);
    if (typeof left === "number" && typeof right === "number") return (left - right) * direction;
    return String(left).localeCompare(String(right), locale, { sensitivity: "base" }) * direction;
  });
}

function renderFlowLines(lines) {
  const columns = [
    ["provider", "flow_provider"],
    ["recipient", "flow_recipient"],
    ["type", "flow_type"],
    ["date", "flow_date"],
    ["amount", "flow_amount"],
  ];
  const head = columns.map(([key, label]) => {
    const active = flowSort.key === key;
    const mark = active ? (flowSort.dir === "asc" ? " ↑" : " ↓") : "";
    const aria = active ? (flowSort.dir === "asc" ? "ascending" : "descending") : "none";
    return `<th data-sort="${key}" aria-sort="${aria}">${xml(t(label))}${mark}</th>`;
  }).join("");
  const body = sortedFlowLines(lines).map((line) => {
    const [provider, recipient, code, date, amount] = line;
    return `<tr><td>${xml(tr(provider))}</td><td>${xml(tr(recipient))}</td><td>${xml(flowType(code))}</td><td>${xml(formatDate(date))}</td><td>${xml(dollars(amount))}</td></tr>`;
  }).join("");
  const table = document.getElementById("flow-lines");
  table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  table.querySelectorAll("th").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.sort;
      if (flowSort.key === key) flowSort.dir = flowSort.dir === "asc" ? "desc" : "asc";
      else flowSort = { key, dir: key === "amount" || key === "date" ? "desc" : "asc" };
      renderFlowLines(lines);
    });
  });
}

function openFlowNode(name) {
  const dialog = document.getElementById("flow-dialog");
  const lines = (((funding.flow_lines || {})[flowYear] || {})[name]) || [];
  if (!dialog || !lines.length) {
    if (dialog && dialog.open) dialog.close();
    return;
  }
  if (dialog.dataset.node !== name) flowSort = { key: "date", dir: "desc" };
  dialog.dataset.node = name;
  const yearLabel = flowYear === "2026" ? t("y2026_popup") : flowYear;
  document.getElementById("flow-dialog-kicker").textContent = t("flow_lines_kicker");
  document.getElementById("flow-dialog-title").textContent = tr(name);
  document.getElementById("flow-dialog-note").textContent = t("flow_lines_note", {
    count: lines.length.toLocaleString(lang === "fr" ? "fr-FR" : "en-US"),
    year: yearLabel,
  });
  document.getElementById("flow-dialog-close").textContent = t("area_close");
  renderFlowLines(lines);
  if (!dialog.open) dialog.showModal();
}

function flow() {
  const merged = new Map();
  funding.flows[flowYear].forEach((link) => {
    const source = flowName(link.source);
    const target = flowName(link.target);
    const key = `${source}\0${target}`;
    merged.set(key, (merged.get(key) || 0) + link.value);
  });
  const links = [...merged.entries()].map(([key, value]) => {
    const [source, target] = key.split("\0");
    return { source, target, value };
  });
  drawFlow(links);
  document.getElementById("flow-years").innerHTML = funding.years.map((year, i) => (
    `<button type="button" class="pill${year === flowYear ? " active" : ""}" data-year="${year}">${yearLabels()[i]}</button>`
  )).join("");
  document.getElementById("flow-years").querySelectorAll(".pill").forEach((button) => {
    button.addEventListener("click", () => {
      flowYear = button.dataset.year;
      flow();
    });
  });
  const flowDialog = document.getElementById("flow-dialog");
  if (flowDialog && flowDialog.open && flowDialog.dataset.node) openFlowNode(flowDialog.dataset.node);
}

function cdf(value) {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(1)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toLocaleString("en-US");
}

function domestic() {
  const rows = data.domestic;
  const years = rows.map((row) => String(row.year));
  const admin = rows.map((row) => row.admin);
  const other = rows.map((row) => Math.max(row.function - row.admin, 0));
  draw("chart-df-comp", [
    { type: "bar", name: t("admin"), x: years, y: admin, marker: { color: "#087DC3" }, customdata: admin.map(cdf), hovertemplate: "%{x}<br>%{customdata} CDF<extra></extra>" },
    { type: "bar", name: t("function_ex"), x: years, y: other, marker: { color: "#645340" }, customdata: other.map(cdf), hovertemplate: "%{x}<br>%{customdata} CDF<extra></extra>" },
  ], {
    barmode: "stack",
    margin: { l: 16, r: 20, t: 12, b: 48 },
    yaxis: { title: { text: t("alloc"), standoff: 12 }, automargin: true, tickformat: "~s" },
    xaxis: { type: "category", tickangle: -45, automargin: true },
    hint: { unit: "cdf" },
  });
  setLegend("chart-df-comp", [["#087DC3", t("admin")], ["#645340", t("function_ex")]]);
  const trendTicks = years.filter((_, index) => index % 2 === 0);
  draw("chart-df-trend", [
    { type: "scatter", mode: "lines+markers", name: t("function"), x: years, y: rows.map((row) => row.function_share * 100), line: { color: "#1D1B18" } },
    { type: "scatter", mode: "lines", name: t("abuja"), x: years, y: years.map(() => 15), line: { color: "#B15158", width: 3 } },
  ], {
    xaxis: { type: "category", tickmode: "array", tickvals: trendTicks, ticktext: trendTicks, tickangle: 0 },
    yaxis: { title: t("share"), range: [0, 20] },
    hint: { unit: "pct" },
  });
  setLegend("chart-df-trend", [["#1D1B18", t("function")], ["#B15158", t("abuja")]]);
  const numericYears = rows.map((row) => row.year);
  draw("chart-df-exec", [
    {
      type: "scatter",
      mode: "lines+markers",
      name: t("function"),
      x: numericYears,
      y: rows.map((row) => row.function_exec_rate * 100),
      line: { color: "#466137", width: 2.5 },
      marker: { color: "#466137", size: 7 },
      hovertemplate: "%{x:.0f}<br>%{y:.1f}%<extra></extra>",
    },
  ], {
    margin: { l: 64, r: 18, t: 28, b: 48 },
    xaxis: {
      tickmode: "array",
      tickvals: numericYears.filter((_, index) => index % 2 === 0),
      tickformat: "d",
      tickangle: 0,
      range: [numericYears[0] - 0.5, numericYears[numericYears.length - 1] + 0.6],
      ticklabelstandoff: 8,
    },
    yaxis: { title: { text: t("exec"), standoff: 10 }, range: [0, 120], ticksuffix: "%", ticklabelstandoff: 8 },
    shapes: [
      { type: "line", x0: 2019.5, x1: 2019.5, y0: 0, y1: 1, yref: "paper", line: { color: "#8a8f98", width: 1.5 } },
      { type: "line", x0: 2025, x1: 2025, y0: 0, y1: 1, yref: "paper", line: { color: "#8a8f98", width: 1.5 } },
    ],
    annotations: [
      { x: 2019.5, y: 1, yref: "paper", text: t("covid"), showarrow: false, xanchor: "right", yanchor: "bottom", xshift: -4, font: { color: "#6E7787", size: 11 } },
      { x: 2025, y: 1, yref: "paper", text: t("freeze"), showarrow: false, xanchor: "right", yanchor: "bottom", xshift: -4, font: { color: "#6E7787", size: 11 } },
    ],
    hint: { unit: "pct" },
  });
  setLegend("chart-df-exec", [["#466137", t("function")]]);
}

function cost() {
  const root = document.getElementById("ce-root");
  root.innerHTML = data.cost_effectiveness.rows.map((row, index) => (
    `<div class="ce-row"><div><h3>${tr(row.name)}</h3><p class="note">${tr(row.burden_label)}</p></div>` +
    `<div id="ce-range-${index}" class="ce-plot"></div><div id="ce-burden-${index}" class="ce-plot"></div></div>`
  )).join("");
  data.cost_effectiveness.rows.forEach((row, index) => {
    const color = ceColors[row.name] || colorAt(index);
    const range = {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      height: 118,
      margin: { l: 8, r: 28, t: 8, b: 36 },
      showlegend: false,
      xaxis: { range: [-150, 5400], tickmode: "array", tickvals: [0, 2500, 5000], ticktext: ["0", "2,500", "5,000"], showgrid: false, automargin: false },
      yaxis: { visible: false, range: [-1, 1] },
    };
    draw(`ce-range-${index}`, [
      { type: "scatter", mode: "lines", x: [row.low, row.high], y: [0, 0], line: { color: "#636C74", width: 2 }, hoverinfo: "skip" },
      {
        type: "scatter",
        mode: "markers",
        x: row.points.map((point) => point.x),
        y: row.points.map(() => 0),
        text: row.points.map((point) => `<b>${point.name || "—"}</b><br>$${Math.round(point.x).toLocaleString("en-US")}<br>${point.year}`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 14, color },
      },
    ], { ...range, hint: { unit: "study", closest: true } });
    const years = row.burden.map((point) => point.year);
    draw(`ce-burden-${index}`, [{
      type: "scatter",
      mode: "lines+markers",
      x: years,
      y: row.burden.map((point) => point.value),
      line: { color, width: 2.5 },
      marker: { symbol: "square", size: 7, color },
      hovertemplate: `${tr(row.name)}<br>%{y:,.0f}<extra></extra>`,
    }], {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      height: 118,
      margin: { l: 46, r: 22, t: 8, b: 36 },
      showlegend: false,
      xaxis: {
        tickmode: "array",
        tickvals: years,
        ticktext: years.map(String),
        tickangle: 0,
        automargin: false,
        range: years.length ? [Math.min(...years) - 0.35, Math.max(...years) + 0.65] : undefined,
      },
      yaxis: { tickformat: ".2s", nticks: 3, automargin: false },
      hint: { unit: "count" },
    });
  });
}

function dollars(value) {
  if (value == null) return "—";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function daySpan(start, end) {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 86400000;
  return Math.max(to - from, 86400000);
}

let selectedDonor = "";
let timelineLimit = "all";

function donorOptions() {
  const select = document.getElementById("donor-select");
  const previous = select.value || selectedDonor;
  const options = funding.donors.map((donor) => donor.name);
  select.innerHTML = options.map((name) => `<option value="${name}">${tr(name)}</option>`).join("");
  select.value = options.includes(previous) ? previous : options[0];
  selectedDonor = select.value;
}

function donorDetail() {
  donorOptions();
  const donor = funding.donors.find((item) => item.name === selectedDonor) || funding.donors[0];
  if (!donor) return;
  if (donor.monthly) drawMonthly("chart-donor-years", donor.monthly, false);
  const healthSeries = (donor.health || []).filter((item) => item.values.some((value) => value));
  draw("chart-donor-health", healthSeries.map((item, index) => ({
    type: "bar",
    orientation: "h",
    name: tr(item.name),
    y: yearLabels(),
    x: item.values,
    marker: { color: healthColors[item.name] || colorAt(index) },
    hovertemplate: "%{y}<br>%{fullData.name}: $%{x:.0f}m<extra></extra>",
  })), {
    barmode: "stack",
    yaxis: {
      type: "category",
      categoryorder: "array",
      categoryarray: [...yearLabels()].reverse(),
      automargin: false,
      ticks: "",
      ticklabelstandoff: 20,
    },
    xaxis: { title: { text: t("usd_m"), standoff: 10 } },
    margin: { l: 148, r: 24, t: 10, b: 48 },
  });
  setLegend("chart-donor-health", healthSeries.map((item, index) => [
    healthColors[item.name] || colorAt(index),
    tr(item.name),
  ]));
  let rows = donor.activities.filter((row) => row.start && row.end)
    .sort((a, b) => Math.abs(b.commitment) - Math.abs(a.commitment));
  if (timelineLimit === "12") rows = rows.slice(0, 12);
  if (!rows.length) {
    document.getElementById("chart-donor-timeline").innerHTML = "";
    return;
  }
  const amounts = rows.map((row) => Math.abs(row.commitment));
  const largest = Math.max(...amounts, 1);
  const minBar = 0.42;
  const widths = amounts.map((value) => minBar + (0.5 * value / largest));
  const height = Math.max(280, rows.length * 36 + 80);
  const today = todayStamp();
  const areaColor = (name) => healthColors[name] || healthColors.Other;
  const areaName = (name) => tr(name || "Other");
  draw("chart-donor-timeline", [{
    type: "bar",
    orientation: "h",
    y: rows.map((_, index) => index),
    base: rows.map((row) => row.start),
    x: rows.map((row) => daySpan(row.start, row.end)),
    width: widths,
    customdata: rows.map((row) => [cleanTitle(row.title), row.start, row.end, dollars(row.commitment), dollars(row.outflow), areaName(row.area), areaColor(row.area)]),
    marker: { color: rows.map((row) => areaColor(row.area)) },
    hovertemplate: "<b>%{customdata[0]}</b><br>%{customdata[1]} – %{customdata[2]}<br>" + t("commitments") + ": %{customdata[3]}<br>" + t("outflow") + ": %{customdata[4]}<extra></extra>",
  }], {
    margin: { l: 16, r: 24, t: 28, b: 36 },
    xaxis: { type: "date", ticklabelstandoff: 10 },
    yaxis: { showticklabels: false, ticks: "", range: [rows.length - 0.5, -0.5] },
    shapes: [{
      type: "line",
      xref: "x",
      yref: "paper",
      x0: today,
      x1: today,
      y0: 0,
      y1: 1,
      line: { color: "#6E7787", width: 1, dash: "dot" },
    }],
    annotations: [{
      x: today,
      y: 1,
      yref: "paper",
      yanchor: "bottom",
      text: t("today"),
      showarrow: false,
      font: { size: 11, color: "#6E7787" },
    }],
    height,
    hint: { unit: "timeline" },
  });
  document.getElementById("chart-donor-timeline").style.height = `${height}px`;
  const areas = [];
  rows.forEach((row) => {
    const name = row.area || "Other";
    if (!areas.includes(name)) areas.push(name);
  });
  setLegend("chart-donor-timeline", areas.map((name) => [areaColor(name), areaName(name)]));
}

function showTab(id) {
  document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item.dataset.tab === id));
  document.querySelectorAll(".panel").forEach((panel) => {
    const on = panel.id === id;
    panel.hidden = !on;
    panel.classList.toggle("active", on);
  });
  const panel = document.getElementById(id);
  if (panel && window.Plotly) {
    panel.querySelectorAll(".chart, .ce-plot").forEach((el) => {
      if (el.data) Plotly.Plots.resize(el);
    });
  }
}

const FUNDING_COLUMNS = ["table", "period", "donor", "health_area", "purpose_code", "from_org", "to_org", "group", "series", "title", "start", "end", "value", "unit"];

function csvEscape(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadCsv(filename, columns, rows) {
  const lines = [columns.join(",")];
  rows.forEach((row) => {
    lines.push(columns.map((column) => csvEscape(row[column])).join(","));
  });
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = downloadName(filename);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function seriesLabel(series) {
  if (series === "outflow") return "terminal_outflow";
  if (series === "commitment") return "terminal_commitment";
  return series;
}

function addSeries(rows, base, series, values, periods) {
  (values || []).forEach((value, index) => {
    rows.push({ ...base, period: periods[index] || "", series, value });
  });
}

function fundingRows() {
  const rows = [];
  const years = funding.years || [];
  const months = funding.months || [];
  ["gross_commitment", "commitment", "disbursement", "expenditure", "outflow"].forEach((series) => {
    addSeries(rows, { table: "monthly", unit: "usd_millions" }, seriesLabel(series), (funding.monthly || {})[series], months);
  });
  const publishers = (list, series) => {
    (list || []).forEach((item) => {
      addSeries(rows, { table: "donor_year", donor: item.name, unit: "usd_millions" }, series, item.values, years);
      (item.members || []).forEach((members, index) => {
        (members || []).forEach((member) => {
          rows.push({
            table: "donor_year_member",
            period: years[index] || "",
            donor: member.name,
            group: item.name,
            series,
            value: member.amount,
            unit: "usd_millions",
          });
        });
      });
    });
  };
  publishers(funding.commitment_by_publisher, "terminal_commitment");
  publishers(funding.outflow_by_publisher, "terminal_outflow");
  (funding.health || []).forEach((item) => {
    addSeries(rows, { table: "health_year", health_area: item.name, unit: "usd_millions" }, "terminal_outflow", item.values, years);
    ["gross_commitment", "commitment", "disbursement", "expenditure", "outflow"].forEach((series) => {
      addSeries(rows, { table: "health_month", health_area: item.name, unit: "usd_millions" }, seriesLabel(series), (item.series || {})[series], months);
    });
  });
  years.forEach((year) => {
    ((funding.flows && funding.flows[year]) || []).forEach((link) => {
      rows.push({
        table: "flow",
        period: year,
        from_org: link.source,
        to_org: link.target,
        value: link.value,
        unit: "usd_millions",
      });
    });
    Object.entries((funding.flow_other && funding.flow_other[year]) || {}).forEach(([group, members]) => {
      (members || []).forEach((member) => {
        rows.push({
          table: "flow_member",
          period: year,
          donor: member.name,
          group,
          value: member.amount,
          unit: "usd_millions",
        });
      });
    });
  });
  (funding.donors || []).forEach((donor) => {
    (donor.activities || []).forEach((activity) => {
      ["commitment", "outflow"].forEach((series) => {
        rows.push({
          table: "activity",
          donor: donor.name,
          health_area: activity.area || "",
          title: activity.title || "",
          start: activity.start || "",
          end: activity.end || "",
          series: seriesLabel(series),
          value: activity[series],
          unit: "usd",
        });
      });
    });
  });
  (funding.active_grants || []).forEach((grant) => {
    (grant.areas || []).forEach((area) => {
      rows.push({
        table: "active_grant_area",
        donor: grant.donor,
        health_area: area.name,
        start: grant.start,
        end: grant.end,
        value: area.amount,
        unit: "usd_millions",
      });
    });
    (grant.codes || []).forEach((code) => {
      rows.push({
        table: "active_grant_purpose",
        donor: grant.donor,
        purpose_code: code.code,
        start: grant.start,
        end: grant.end,
        value: code.amount,
        unit: "usd_millions",
      });
    });
  });
  return rows;
}

function downloadTab(which) {
  if (which === "funding") {
    downloadCsv("fast-drc-donor-funding.csv", FUNDING_COLUMNS, fundingRows());
    return;
  }
  if (which === "domestic") {
    downloadCsv("fast-drc-domestic-financing.csv", [
      "year",
      "health_administration_cdf",
      "health_function_cdf",
      "health_function_share_of_budget",
      "health_function_execution_rate",
    ], (data.domestic || []).map((row) => ({
      year: row.year,
      health_administration_cdf: row.admin,
      health_function_cdf: row.function,
      health_function_share_of_budget: row.function_share,
      health_function_execution_rate: row.function_exec_rate,
    })));
    return;
  }
  const rows = [];
  ((data.cost_effectiveness && data.cost_effectiveness.rows) || []).forEach((row) => {
    (row.points || []).forEach((point) => {
      rows.push({
        table: "cost_per_daly",
        health_area: row.name,
        intervention: point.name,
        year: point.year,
        value: point.x,
        unit: "usd",
      });
    });
    (row.burden || []).forEach((point) => {
      rows.push({
        table: "burden",
        health_area: row.name,
        measure: row.burden_label,
        year: point.year,
        value: point.value,
      });
    });
  });
  downloadCsv("fast-drc-cost-effectiveness.csv", ["table", "health_area", "intervention", "measure", "year", "value", "unit"], rows);
}

function tabs() {
  document.querySelectorAll("[data-download]").forEach((button) => {
    button.addEventListener("click", () => downloadTab(button.dataset.download));
  });
  document.getElementById("learn-more")?.addEventListener("click", () => {
    document.getElementById("home-views")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("about-data")?.addEventListener("click", () => {
    const dialog = document.getElementById("about-dialog");
    if (!dialog) return;
    fillAbout();
    if (!dialog.open) dialog.showModal();
  });
  const aboutDialog = document.getElementById("about-dialog");
  const aboutClose = document.getElementById("about-close");
  if (aboutClose && aboutDialog) aboutClose.addEventListener("click", () => aboutDialog.close());
  if (aboutDialog) {
    aboutDialog.addEventListener("click", (event) => {
      if (event.target === aboutDialog) aboutDialog.close();
    });
  }
  const flowDialog = document.getElementById("flow-dialog");
  const flowClose = document.getElementById("flow-dialog-close");
  if (flowClose && flowDialog) flowClose.addEventListener("click", () => flowDialog.close());
  if (flowDialog) {
    flowDialog.addEventListener("click", (event) => {
      if (event.target === flowDialog) flowDialog.close();
    });
    flowDialog.addEventListener("close", hideHover);
  }
  const grantDialog = document.getElementById("grant-dialog");
  const grantClose = document.getElementById("grant-dialog-close");
  if (grantClose && grantDialog) grantClose.addEventListener("click", () => grantDialog.close());
  if (grantDialog) {
    grantDialog.addEventListener("click", (event) => {
      if (event.target === grantDialog) grantDialog.close();
    });
  }
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => showTab(button.dataset.tab));
  });
  document.addEventListener("click", (event) => {
    const card = event.target.closest("[data-goto]");
    if (!card) return;
    showTab(card.dataset.goto);
    const view = card.dataset.view;
    if (!view) return;
    const pill = document.querySelector(`#fund-nav [data-view="${view}"]`);
    if (pill) pill.click();
  });
  document.getElementById("fund-nav").querySelectorAll(".pill").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.dataset.view;
      document.getElementById("fund-overview").hidden = view !== "overview";
      document.getElementById("fund-detail").hidden = view !== "detail";
      document.getElementById("fund-areas").hidden = view !== "areas";
      document.querySelectorAll("[data-hero]").forEach((hero) => {
        hero.hidden = hero.dataset.hero !== view;
      });
      document.getElementById("fund-nav").querySelectorAll(".pill").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
      if (view === "detail") donorDetail();
      if (view === "areas") {
        areaTrends();
        ["chart-bubbles", "chart-donut"].forEach((id) => {
          const chart = document.getElementById(id);
          if (chart && chart.data && window.Plotly) Plotly.Plots.resize(chart);
        });
      }
    });
  });
  const portionNav = document.getElementById("portion-nav");
  if (portionNav) {
    portionNav.querySelectorAll(".pill").forEach((button) => {
      button.addEventListener("click", () => {
        portionRank = button.dataset.rank;
        portionNav.querySelectorAll(".pill").forEach((item) => item.classList.toggle("active", item === button));
        portions();
      });
    });
  }
  document.getElementById("donor-select").addEventListener("change", () => {
    selectedDonor = document.getElementById("donor-select").value;
    donorDetail();
  });
  const timelineLimitNav = document.getElementById("timeline-limit");
  if (timelineLimitNav) {
    timelineLimitNav.querySelectorAll(".pill").forEach((button) => {
      button.addEventListener("click", () => {
        timelineLimit = button.dataset.limit;
        timelineLimitNav.querySelectorAll(".pill").forEach((item) => item.classList.toggle("active", item === button));
        donorDetail();
      });
    });
  }
  const board = document.getElementById("area-board");
  if (board) {
    const openFrom = (event) => {
      const card = event.target.closest(".area-card");
      if (!card) return;
      if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
      if (event.type === "keydown") event.preventDefault();
      openArea(card.dataset.area);
    };
    board.addEventListener("click", openFrom);
    board.addEventListener("keydown", openFrom);
  }
  const dialog = document.getElementById("area-dialog");
  const close = document.getElementById("area-dialog-close");
  if (close && dialog) close.addEventListener("click", () => dialog.close());
  if (dialog) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", hideHover);
  }
  document.getElementById("lang").addEventListener("click", () => {
    lang = lang === "en" ? "fr" : "en";
    render();
  });
}

function shiftStamp(iso, deltaYears) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return "";
  const year = Number(match[1]) + deltaYears;
  const month = Number(match[2]);
  const day = Number(match[3]);
  const last = new Date(year, month, 0).getDate();
  return `${year}-${match[2]}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

function openCommitments(day) {
  return (funding.active || []).filter((item) => item.commitment && item.start && item.end && item.start <= day && day <= item.end);
}

function grantRows(kind, day) {
  const open = openCommitments(day);
  if (kind === "top") return [...open].sort((a, b) => b.commitment - a.commitment).slice(0, 10);
  const horizon = shiftStamp(day, 1);
  return open.filter((item) => item.end <= horizon);
}

function priorStamp(iso) {
  return shiftStamp(iso, -1);
}

function formatMonth(ym) {
  return formatDate(`${ym}-01`).replace(/^\d+\s/, "");
}

function areaTrends() {
  const board = document.getElementById("area-board");
  if (!board) return;
  const updated = figureAsOf();
  const prior = priorStamp(updated);
  const months = funding.months || [];
  const lede = document.getElementById("area-lede");
  if (lede && months.length) {
    lede.textContent = t("area_lede", {
      date: formatDate(updated),
      prior: formatDate(prior),
      end: formatMonth(months[months.length - 1]),
    });
  }
  const headlineOf = (item) => (item.ytd != null ? item.ytd : ((item.values || [])[2] || 0));
  const series = funding.health
    .filter((item) => (item.monthly || item.values).some((value) => value) || item.ytd || item.prior)
    .slice()
    .sort((a, b) => headlineOf(b) - headlineOf(a) || a.name.localeCompare(b.name));
  board.innerHTML = series.map((item) => {
    const color = healthColors[item.name] || "#002C46";
    const values = item.monthly || item.values;
    const recent = months
      .map((month, index) => ({ date: `${month}-01`, value: values[index] || 0 }))
      .filter((point) => point.date >= "2025-01-01");
    const headline = item.ytd != null ? item.ytd : (item.values[2] || 0);
    const delta = item.prior != null ? headline - item.prior : 0;
    const line = recent.length ? trendline(recent, color) : "";
    return `<article class="area-card" data-area="${xml(item.name)}" role="button" tabindex="0"><header><i style="background:${color}"></i><span>${tr(item.name)}</span></header><div class="figure"><b>${money(headline)}</b><span class="area-kicker">${t("area_kicker")}</span><p class="delta">${money(delta, true)} ${t("area_vs")}</p></div>${line}</article>`;
  }).join("");
  bubbles();
  purposeDonut();
}

function openArea(name) {
  const item = (funding.health || []).find((row) => row.name === name);
  const dialog = document.getElementById("area-dialog");
  if (!item || !item.series || !dialog) return;
  dialog.dataset.area = name;
  document.getElementById("area-dialog-kicker").textContent = t("area_detail");
  document.getElementById("area-dialog-title").textContent = tr(name);
  document.getElementById("area-dialog-note").textContent = t("area_detail_note");
  const areaDefs = {
    "Health systems": "gloss_def_systems",
    "Nutrition": "gloss_def_nutrition",
    "Infectious disease control": "gloss_def_idc",
    "Malaria": "gloss_def_malaria",
    "HIV and other STIs": "gloss_def_hiv",
    "Reproductive health": "gloss_def_rh",
    "Tuberculosis": "gloss_def_tb",
    "Basic health care": "gloss_def_basic",
    "NCDs and mental health": "gloss_def_ncd",
    "Other": "gloss_def_other",
  };
  const definition = document.getElementById("area-dialog-def");
  if (definition) definition.textContent = t(areaDefs[name] || "gloss_def_other");
  document.getElementById("area-dialog-top").textContent = t("area_top");
  document.getElementById("area-dialog-top-note").textContent = t("area_top_note");
  document.getElementById("area-dialog-close").textContent = t("area_close");
  const years = (funding.years || ["2024", "2025", "2026"]).map((year) => (year === "2026" ? t("y2026_popup") : year));
  document.getElementById("area-contributors").innerHTML = (item.contributors || []).map((rows, index) => {
    const lines = (rows || []).map((row) => `<li><span>${xml(tr(row.name))}</span><b>${xml(hoverAmount(row.amount))}</b></li>`).join("");
    const empty = `<li><span>${xml(t("area_none"))}</span></li>`;
    return `<section><h3>${xml(years[index] || "")}</h3><ol>${lines || empty}</ol></section>`;
  }).join("");
  if (!dialog.open) dialog.showModal();
  const color = healthColors[name] || "#002C46";
  const outflowGray = "#4A5568";
  const thinGray = "#8A93A0";
  const x = (funding.months || []).map((month) => `${month}-01`);
  const line = (label, values, stroke, width, dash) => ({
    type: "scatter",
    mode: "lines",
    name: label,
    x,
    y: values,
    line: { color: stroke, width, dash: dash || "solid", shape: "spline", smoothing: 0.65 },
  });
  const areaTraces = [
    line(t("disbursements"), item.series.disbursement, thinGray, 1.25, "3px,3px"),
    line(t("expenditures"), item.series.expenditure, thinGray, 1.25, "12px,5px"),
    line(t("outflow"), item.series.outflow, outflowGray, 2.5),
    line(t("commitments"), item.series.commitment, color, 2.5),
  ];
  const areaLegend = [
    [color, t("commitments"), "solid"],
    [outflowGray, t("outflow"), "solid"],
    [thinGray, t("disbursements"), "dash"],
    [thinGray, t("expenditures"), "longdash"],
  ];
  draw("chart-area-detail", areaTraces, {
    margin: { l: 64, r: 20, t: 28, b: 56 },
    xaxis: { type: "date", tickformat: "%b %Y", dtick: "M6", ticklabelstandoff: 10, automargin: true },
    yaxis: { title: { text: t("usd_m"), standoff: 12 }, rangemode: "tozero", ticklabelstandoff: 8, automargin: true },
    shapes: [{
      type: "line",
      x0: "2025-01-01",
      x1: "2025-01-01",
      y0: 0,
      y1: 1,
      yref: "paper",
      line: { color: "#6E7787", width: 1, dash: "dot" },
    }],
    annotations: [{
      x: "2025-01-01",
      y: 1,
      yref: "paper",
      text: t("freeze_full"),
      showarrow: false,
      yanchor: "bottom",
      font: { size: 11, color: "#6E7787" },
    }],
    hint: {
      unit: "usd",
      order: [t("commitments"), t("outflow"), t("disbursements"), t("expenditures")],
    },
  });
  setLegend("chart-area-detail", areaLegend);
}

function bubbles() {
  const host = document.getElementById("chart-bubbles");
  if (!host || !funding.active_grants) return;
  const today = todayStamp();
  const cells = new Map();
  (funding.active_grants || []).forEach((grant) => {
    if (!(grant.start && grant.end && grant.start <= today && today <= grant.end)) return;
    grant.areas.forEach((area) => {
      const donor = grant.donor || "Other";
      const key = `${donor}\0${area.name}`;
      cells.set(key, (cells.get(key) || 0) + area.amount);
    });
  });
  const byDonor = new Map();
  cells.forEach((amount, key) => {
    const donor = key.split("\0")[0];
    byDonor.set(donor, (byDonor.get(donor) || 0) + amount);
  });
  const ranked = [...byDonor.entries()].sort((a, b) => b[1] - a[1]);
  let named = ranked.filter(([, total]) => total >= 15).map(([name]) => name);
  if (named.length < 5) named = ranked.slice(0, Math.min(6, ranked.length)).map(([name]) => name);
  const keep = new Set(named);
  const rolled = new Map();
  const otherParts = new Map();
  cells.forEach((amount, key) => {
    const [donor, area] = key.split("\0");
    const label = keep.has(donor) ? donor : "Other";
    const next = `${label}\0${area}`;
    rolled.set(next, (rolled.get(next) || 0) + amount);
    if (label === "Other") {
      if (!otherParts.has(area)) otherParts.set(area, []);
      otherParts.get(area).push({ name: donor, amount });
    }
  });
  const areaTotals = new Map();
  const donorTotals = new Map();
  rolled.forEach((amount, key) => {
    const [donor, area] = key.split("\0");
    areaTotals.set(area, (areaTotals.get(area) || 0) + amount);
    donorTotals.set(donor, (donorTotals.get(donor) || 0) + amount);
  });
  const areas = [...areaTotals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const donors = [...donorTotals.entries()]
    .filter(([name]) => name !== "Other")
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);
  const yOrder = donorTotals.has("Other") ? ["Other", ...donors.slice().reverse()] : donors.slice().reverse();
  if (!rolled.size) return;
  const x = [];
  const y = [];
  const size = [];
  const color = [];
  const custom = [];
  rolled.forEach((amount, key) => {
    const [donor, area] = key.split("\0");
    const share = amount / (areaTotals.get(area) || amount);
    const swatch = healthColors[area] || "#D9D9D9";
    const members = (otherParts.get(area) || []).slice().sort((a, b) => b.amount - a.amount);
    const packed = members.map((item) => `${item.name}\u001f${item.amount}`).join("\u001e");
    x.push(tr(area));
    y.push(tr(donor));
    size.push(share);
    color.push(swatch);
    custom.push([tr(donor), tr(area), hoverAmount(amount), `${(share * 100).toFixed(1)}%`, swatch, donor === "Other" ? packed : ""]);
  });
  const fullShare = 64;
  draw("chart-bubbles", [{
    type: "scatter",
    mode: "markers",
    x,
    y,
    customdata: custom,
    marker: {
      size,
      sizemode: "area",
      sizeref: 2 / (fullShare * fullShare),
      sizemin: 4,
      color,
      line: { width: 0 },
      opacity: 0.9,
    },
    hoverinfo: "none",
  }], {
    height: Math.max(480, 120 + yOrder.length * 64),
    margin: { l: 168, r: 28, t: 92, b: 20 },
    xaxis: {
      type: "category",
      side: "top",
      categoryorder: "array",
      categoryarray: areas.map((name) => tr(name)),
      tickangle: -32,
      automargin: true,
      showgrid: true,
      gridcolor: "rgba(0,44,70,0.16)",
    },
    yaxis: {
      type: "category",
      categoryorder: "array",
      categoryarray: yOrder.map((name) => tr(name)),
      automargin: true,
      showgrid: true,
      gridcolor: "rgba(0,44,70,0.16)",
    },
    hint: { closest: true, unit: "bubble" },
  });
  const roster = [];
  otherParts.forEach((items) => items.forEach((item) => {
    const found = roster.find((row) => row.name === item.name);
    if (found) found.amount += item.amount;
    else roster.push({ name: item.name, amount: item.amount });
  }));
  roster.sort((a, b) => b.amount - a.amount);
  host.querySelectorAll(".ytick text").forEach((node) => {
    if (node.textContent !== tr("Other")) return;
    node.style.cursor = "help";
    node.addEventListener("mouseenter", (event) => {
      cancelHide();
      const card = hoverCard();
      card.innerHTML = `<div class="hover-title">${xml(tr("Other"))}</div>${otherList(roster, "Other")}`;
      placeHover(card, { clientX: event.clientX, clientY: event.clientY });
    });
    node.addEventListener("mouseleave", scheduleHide);
  });
}

function dacName(code) {
  const table = window.FAST_DAC || {};
  const pack = table[lang] || table.en || {};
  return pack[code] || (table.en && table.en[code]) || code;
}

function mixWhite(hex, amount) {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift) => Math.round(((value >> shift) & 255) * (1 - amount) + 255 * amount);
  return `#${[channel(16), channel(8), channel(0)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function purposeDonut() {
  const host = document.getElementById("chart-donut");
  if (!host || !funding.active_grants) return;
  const today = todayStamp();
  const totals = new Map();
  funding.active_grants.forEach((grant) => {
    if (!(grant.start && grant.end && grant.start <= today && today <= grant.end)) return;
    (grant.codes || []).forEach((item) => {
      if (item.amount > 0) totals.set(item.code, (totals.get(item.code) || 0) + item.amount);
    });
  });
  const grouped = new Map();
  totals.forEach((amount, code) => {
    const parent = code.length <= 3 ? code : code.slice(0, 3);
    if (!grouped.has(parent)) grouped.set(parent, []);
    grouped.get(parent).push({ code, amount });
  });
  const parents = [...grouped.entries()].sort((a, b) => {
    const left = a[1].reduce((sum, item) => sum + item.amount, 0);
    const right = b[1].reduce((sum, item) => sum + item.amount, 0);
    return right - left;
  });
  if (!parents.length) return;
  const dac3Colors = { "121": "#645340", "122": "#087DC3", "123": "#466137", "130": "#B15158", "160": "#D08F37", "120": "#636C74" };
  const innerValues = [];
  const innerLabels = [];
  const innerColors = [];
  const innerCustom = [];
  const outerValues = [];
  const outerLabels = [];
  const outerColors = [];
  const outerCustom = [];
  let total = 0;
  parents.forEach(([parent]) => {
    total += grouped.get(parent).reduce((sum, item) => sum + item.amount, 0);
  });
  parents.forEach(([parent, items]) => {
    const base = dac3Colors[parent] || "#636C74";
    const parentAmount = items.reduce((sum, item) => sum + item.amount, 0);
    const parentShare = `${((parentAmount / total) * 100).toFixed(1)}%`;
    const parentTitle = `${parent} ${dacName(parent)}`;
    outerValues.push(parentAmount);
    outerLabels.push(dacName(parent));
    outerColors.push(base);
    outerCustom.push([t("donut_dac3"), parentTitle, hoverAmount(parentAmount), parentShare, "", base].join("\u001f"));
    items.sort((a, b) => b.amount - a.amount);
    items.forEach((item, index) => {
      const tint = mixWhite(base, items.length === 1 ? 0.28 : 0.18 + (0.5 * index) / Math.max(items.length - 1, 1));
      const share = `${((item.amount / total) * 100).toFixed(1)}%`;
      const ofGroup = `${t("donut_of_group")}: ${((item.amount / parentAmount) * 100).toFixed(1)}%`;
      const broad = item.code.length <= 3 ? t("donut_broad") : "";
      const detail = [ofGroup, broad].filter(Boolean).join(" · ");
      innerValues.push(item.amount);
      innerLabels.push(dacName(item.code));
      innerColors.push(tint);
      innerCustom.push([t("donut_dac5"), `${item.code} ${dacName(item.code)}`, hoverAmount(item.amount), share, detail, tint].join("\u001f"));
    });
  });
  const outerHole = 0.64;
  const pad = 0.04;
  const span = (1 - pad * 2) * outerHole;
  const inner0 = 0.5 - span / 2;
  const inner1 = 0.5 + span / 2;
  const wrapName = (name) => {
    if (name.length <= 18) return name;
    const lines = [];
    let line = "";
    name.split(" ").forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (next.length > 18 && line) {
        lines.push(line);
        line = word;
      } else line = next;
    });
    if (line) lines.push(line);
    return lines.join("<br>");
  };
  const ring = (values, labels, colors, custom, hole, domain, textColor, textinfo, textposition) => ({
    type: "pie",
    values,
    labels,
    customdata: custom,
    hole,
    domain,
    sort: false,
    direction: "clockwise",
    rotation: 90,
    marker: { colors, line: { color: "#fff", width: 2 } },
    textinfo,
    textposition,
    insidetextorientation: "horizontal",
    textfont: { family: '"Golos Text", sans-serif', size: 11, color: textColor },
    hoverinfo: "none",
  });
  const outerWrapped = outerLabels.map(wrapName);
  draw("chart-donut", [
    ring(innerValues, innerLabels, innerColors, innerCustom, 0.58, { x: [0.3, 0.7], y: [0.3, 0.7] }, "#002C46", "none", "none"),
    ring(outerValues, outerWrapped, outerColors, outerCustom, outerHole, { x: [0.18, 0.82], y: [0.18, 0.82] }, "#002C46", "label", "outside"),
  ], {
    margin: { l: 24, r: 24, t: 12, b: 12 },
    annotations: [{
      text: `<b>${money(total)}</b><br>${t("donut_center")}`,
      showarrow: false,
      x: 0.5,
      y: 0.5,
      xref: "paper",
      yref: "paper",
      font: { family: '"Golos Text", sans-serif', size: 14, color: "#002C46" },
    }],
    hint: { closest: true, unit: "donut" },
  });
  const table = [`<table class="donut-table"><thead><tr><th>${t("donut_col_purpose")}</th><th>${t("donut_col_amount")}</th><th>${t("donut_col_share")}</th></tr></thead><tbody>`];
  parents.forEach(([parent, items]) => {
    const base = dac3Colors[parent] || "#636C74";
    const parentAmount = items.reduce((sum, item) => sum + item.amount, 0);
    const parentShare = `${((parentAmount / total) * 100).toFixed(1)}%`;
    table.push(`<tr class="donut-group"><td><i style="background:${base}"></i>${xml(dacName(parent))}</td><td>${xml(money(parentAmount))}</td><td>${parentShare}</td></tr>`);
    items.forEach((item, index) => {
      const tint = mixWhite(base, items.length === 1 ? 0.28 : 0.18 + (0.5 * index) / Math.max(items.length - 1, 1));
      const itemShare = `${((item.amount / total) * 100).toFixed(1)}%`;
      table.push(`<tr><td class="donut-child"><i style="background:${tint}"></i>${xml(dacName(item.code))}</td><td>${xml(money(item.amount))}</td><td>${itemShare}</td></tr>`);
    });
  });
  table.push("</tbody></table>");
  const hostTable = document.getElementById("donut-table");
  if (hostTable) hostTable.innerHTML = table.join("");
}

function countText(value) {
  return Number(value || 0).toLocaleString(lang === "fr" ? "fr-FR" : "en-US");
}

function shareText(blank, total) {
  if (!total) return "—";
  if (!blank) return "0%";
  const pct = (100 * blank) / total;
  const digits = {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  };
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  if (pct < 0.1) return `<${(0.1).toLocaleString(locale, digits)}%`;
  return `${pct.toLocaleString(locale, digits)}%`;
}

function fillAbout() {
  const coverage = funding.coverage;
  if (!coverage) return;
  document.getElementById("about-kicker").textContent = t("fund_eyebrow");
  document.getElementById("about-title").textContent = t("about_title");
  document.getElementById("about-close").textContent = t("area_close");
  document.getElementById("about-scope").textContent = t("about_scope");
  document.getElementById("about-missing-h").textContent = t("about_missing_h");
  document.getElementById("about-missing-note").textContent = t("about_missing_note");
  const stats = document.getElementById("about-stats");
  stats.replaceChildren();
  [
    ["about_orgs", countText(coverage.organizations)],
    ["about_grants", countText(coverage.grants)],
    ["about_lines", countText(coverage.lines)],
    ["about_from", countText(coverage.lines_from_2024)],
    ["about_before", countText(coverage.lines_before_2024)],
    ["about_latest", formatDate(coverage.latest_transaction)],
    ["about_pulled", formatDate(coverage.pulled)],
  ].forEach(([key, value]) => {
    const cell = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = t(key);
    const figure = document.createElement("b");
    figure.textContent = value;
    cell.append(label, figure);
    stats.append(cell);
  });
  const table = document.getElementById("about-missing");
  table.replaceChildren();
  const head = document.createElement("tr");
  ["about_field", "about_blank", "about_share"].forEach((key) => {
    const cell = document.createElement("th");
    cell.textContent = t(key);
    head.append(cell);
  });
  table.append(head);
  (coverage.missing || []).forEach((row) => {
    const line = document.createElement("tr");
    [t(`miss_${row.field}`), countText(row.blank), shareText(row.blank, row.of)].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      line.append(cell);
    });
    table.append(line);
  });
}

function render() {
  applyText();
  fillAbout();
  kpis();
  totals();
  stacked("chart-commitments", funding.commitment_by_publisher);
  stacked("chart-outflow", funding.outflow_by_publisher);
  health();
  portions();
  flow();
  donorDetail();
  areaTrends();
  const dialog = document.getElementById("area-dialog");
  if (dialog && dialog.open && dialog.dataset.area) openArea(dialog.dataset.area);
  const flowDialog = document.getElementById("flow-dialog");
  if (flowDialog && flowDialog.open && flowDialog.dataset.node) openFlowNode(flowDialog.dataset.node);
  const grantDialog = document.getElementById("grant-dialog");
  if (grantDialog && grantDialog.open && grantDialog.dataset.kind) openGrantList(grantDialog.dataset.kind);
  domestic();
  cost();
}

function health() {
  draw("chart-health", funding.health.map((item, index) => ({
    type: "bar",
    orientation: "h",
    name: tr(item.name),
    y: yearLabels(),
    x: item.values,
    marker: { color: healthColors[item.name] || colorAt(index) },
    hovertemplate: "%{y}<br>%{fullData.name}: $%{x:.0f}m<extra></extra>",
  })), {
    barmode: "stack",
    yaxis: {
      type: "category",
      categoryorder: "array",
      categoryarray: [...yearLabels()].reverse(),
      automargin: false,
      ticks: "",
      ticklabelstandoff: 20,
    },
    xaxis: { title: { text: t("usd_m"), standoff: 10 } },
    margin: { l: 148, r: 24, t: 10, b: 48 },
  });
  setLegend("chart-health", funding.health.map((item, index) => [
    healthColors[item.name] || colorAt(index),
    tr(item.name),
  ]));
}

render();
tabs();
