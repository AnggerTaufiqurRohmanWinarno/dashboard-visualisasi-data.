// DataVista — analisis dataset Online Retail dari UCI Machine Learning Repository.
// Data dimuat dari CSV publik dan dapat diganti dengan file CSV/XLSX milik pengguna.
// Tidak ada angka penjualan simulasi yang ditanam di dalam aplikasi.

const PUBLIC_CSV_URL =
  "https://raw.githubusercontent.com/dbdmg/data-science-lab/master/datasets/online_retail.csv";

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];

const $ = (id) => document.getElementById(id);

let groupStore = new Map();
let dashboardCharts = {};
let sourceStats = {};
let activeSourceName = "UCI Online Retail";

const formatNumber = (value) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(value);

const formatGBP = (value) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0
  }).format(value);

const formatGBPCompact = (value) => {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `£${(value / 1_000_000).toFixed(1)}m`;
  if (abs >= 1_000) return `£${(value / 1_000).toFixed(0)}k`;
  return `£${value.toFixed(0)}`;
};

function normalizeHeader(value) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function buildFieldMap(fields) {
  const normalized = new Map(fields.map((field) => [normalizeHeader(field), field]));
  const find = (...aliases) => {
    for (const alias of aliases) {
      if (normalized.has(alias)) return normalized.get(alias);
    }
    return null;
  };

  return {
    invoice: find("invoiceno", "invoice", "invoicenumber"),
    stock: find("stockcode", "productcode", "sku"),
    description: find("description", "product", "productname"),
    quantity: find("quantity", "qty"),
    date: find("invoicedate", "date", "transactiondate"),
    price: find("unitprice", "price", "unitcost"),
    customer: find("customerid", "customer", "customeridnumber"),
    country: find("country", "customerCountry".toLowerCase())
  };
}

function parseRetailDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;

  // UCI CSV mirrors commonly use YYYY-MM-DD HH:mm:ss.
  // Some spreadsheet exports use M/D/YYYY HH:mm.
  const text = String(value ?? "").trim();
  if (!text) return null;

  const usDate = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );

  if (usDate) {
    const month = Number(usDate[1]);
    const day = Number(usDate[2]);
    const year = Number(usDate[3]);
    const hour = Number(usDate[4] || 0);
    const minute = Number(usDate[5] || 0);
    const second = Number(usDate[6] || 0);
    const parsed = new Date(year, month - 1, day, hour, minute, second);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function createEmptyStats() {
  return {
    sourceRows: 0,
    validRows: 0,
    cancelledRows: 0,
    invalidRows: 0,
    returnRows: 0,
    minDate: null,
    maxDate: null
  };
}

function addValidRecord(row, fields) {
  sourceStats.sourceRows += 1;

  const invoice = String(row[fields.invoice] ?? "").trim();
  if (!invoice) {
    sourceStats.invalidRows += 1;
    return;
  }

  // UCI defines invoice numbers beginning with C as cancellations.
  if (/^C/i.test(invoice)) {
    sourceStats.cancelledRows += 1;
    return;
  }

  const quantity = Number(String(row[fields.quantity] ?? "").replace(/,/g, ""));
  const unitPrice = Number(String(row[fields.price] ?? "").replace(/,/g, ""));
  const date = parseRetailDate(row[fields.date]);
  const description = String(row[fields.description] ?? "").trim();

  if (
    !Number.isFinite(quantity) ||
    quantity === 0 ||
    !Number.isFinite(unitPrice) ||
    unitPrice <= 0 ||
    !date ||
    !description
  ) {
    sourceStats.invalidRows += 1;
    return;
  }

  const country = String(row[fields.country] ?? "").trim() || "Unknown";
  const customer = String(row[fields.customer] ?? "").trim();
  const stockCode = String(row[fields.stock] ?? "").trim();
  const productKey = stockCode ? `${stockCode} — ${description}` : description;
  const year = String(date.getFullYear());
  const monthKey = `${year}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const amount = quantity * unitPrice;
  const groupKey = `${year}|||${country}`;

  if (!groupStore.has(groupKey)) {
    groupStore.set(groupKey, {
      year,
      country,
      revenue: 0,
      quantity: 0,
      validRows: 0,
      returnRows: 0,
      invoices: new Set(),
      customers: new Set(),
      products: new Map(),
      months: new Map()
    });
  }

  const group = groupStore.get(groupKey);
  group.revenue += amount;
  group.quantity += quantity;
  group.validRows += 1;
  group.invoices.add(invoice);

  if (customer) group.customers.add(customer);
  if (quantity < 0) {
    group.returnRows += 1;
    sourceStats.returnRows += 1;
  }

  group.products.set(productKey, (group.products.get(productKey) || 0) + amount);
  group.months.set(monthKey, (group.months.get(monthKey) || 0) + amount);

  sourceStats.validRows += 1;
  if (!sourceStats.minDate || date < sourceStats.minDate) sourceStats.minDate = date;
  if (!sourceStats.maxDate || date > sourceStats.maxDate) sourceStats.maxDate = date;
}

function setLoading(message) {
  $("sourceDot").classList.add("loading");
  $("sourceDot").classList.remove("error");
  $("sourceStatus").textContent = message;
  $("errorMessage").hidden = true;
  $("reloadPublicBtn").disabled = true;
  $("fileInput").disabled = true;
}

function setError(message) {
  $("sourceDot").classList.remove("loading");
  $("sourceDot").classList.add("error");
  $("sourceStatus").textContent = "Dataset belum berhasil dimuat";
  $("sourceMeta").textContent = "Periksa koneksi internet atau gunakan file dataset lokal.";
  $("errorMessage").textContent = message;
  $("errorMessage").hidden = false;
  $("reloadPublicBtn").disabled = false;
  $("fileInput").disabled = false;
  $("yearFilter").disabled = true;
  $("countryFilter").disabled = true;
  $("resetFilters").disabled = true;
}

function resetDataState() {
  groupStore = new Map();
  sourceStats = createEmptyStats();
  $("yearFilter").innerHTML = '<option value="all">Semua tahun</option>';
  $("countryFilter").innerHTML = '<option value="all">Semua negara</option>';
  $("yearFilter").disabled = true;
  $("countryFilter").disabled = true;
  $("resetFilters").disabled = true;
  $("totalRevenue").textContent = "—";
  $("invoiceCount").textContent = "—";
  $("quantitySold").textContent = "—";
  $("customerCount").textContent = "—";
  $("revenueNote").textContent = "Menunggu dataset";
  $("insightText").textContent = "Insight akan dibuat otomatis setelah dataset berhasil dimuat.";
  $("dataFootnote").textContent = "Data sedang diproses.";
  $("periodBadge").innerHTML = '<span class="status-dot"></span> MEMUAT DATA';
  destroyCharts();
}

function destroyCharts() {
  Object.values(dashboardCharts).forEach((chart) => chart?.destroy());
  dashboardCharts = {};
}

function processCsvStream(fileOrUrl, isRemote, sourceName) {
  resetDataState();
  activeSourceName = sourceName;
  setLoading(isRemote ? "Mengunduh dataset publik..." : `Membaca ${sourceName}...`);

  let fieldMap = null;
  let lastStatusUpdate = 0;

  const config = {
    download: isRemote,
    header: true,
    skipEmptyLines: true,
    worker: true,
    chunkSize: 1024 * 1024,
    chunk(results) {
      if (!fieldMap) {
        fieldMap = buildFieldMap(results.meta.fields || Object.keys(results.data[0] || {}));
        if (!fieldMap.invoice || !fieldMap.quantity || !fieldMap.price || !fieldMap.date || !fieldMap.description) {
          throw new Error("Kolom wajib tidak ditemukan. Pastikan file memiliki InvoiceNo, Description, Quantity, InvoiceDate, dan UnitPrice.");
        }
      }

      for (const row of results.data) addValidRecord(row, fieldMap);

      if (sourceStats.sourceRows - lastStatusUpdate >= 25000) {
        lastStatusUpdate = sourceStats.sourceRows;
        $("sourceStatus").textContent = `Memproses ${formatNumber(sourceStats.sourceRows)} baris data...`;
      }
    },
    complete() {
      if (sourceStats.validRows === 0) {
        setError("Tidak ditemukan transaksi valid. Pastikan file yang digunakan adalah dataset Online Retail dengan kolom yang sesuai.");
        return;
      }
      finishLoading();
    },
    error(error) {
      setError(`Gagal membaca data: ${error.message || error}. Kamu dapat mengunduh CSV dari tautan sumber lalu mengimpornya secara manual.`);
    }
  };

  try {
    Papa.parse(isRemote ? fileOrUrl : fileOrUrl, config);
  } catch (error) {
    setError(`Tidak dapat memulai pembacaan dataset: ${error.message}`);
  }
}

async function processExcelFile(file) {
  resetDataState();
  activeSourceName = file.name;
  setLoading(`Membaca file ${file.name}...`);

  try {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "" });

    if (!rows.length) throw new Error("Sheet pertama tidak berisi data.");

    const fields = Object.keys(rows[0]);
    const fieldMap = buildFieldMap(fields);

    if (!fieldMap.invoice || !fieldMap.quantity || !fieldMap.price || !fieldMap.date || !fieldMap.description) {
      throw new Error("Kolom wajib tidak ditemukan. Periksa nama kolom pada file Excel.");
    }

    const batchSize = 10000;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      for (const row of batch) addValidRecord(row, fieldMap);
      $("sourceStatus").textContent = `Memproses ${formatNumber(Math.min(i + batchSize, rows.length))} dari ${formatNumber(rows.length)} baris...`;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (!sourceStats.validRows) throw new Error("Tidak ditemukan transaksi valid.");
    finishLoading();
  } catch (error) {
    setError(`File tidak dapat diproses: ${error.message}`);
  }
}

function finishLoading() {
  populateFilters();
  $("sourceDot").classList.remove("loading", "error");
  $("sourceStatus").textContent = "Dataset berhasil dimuat";
  $("sourceMeta").textContent =
    `${formatNumber(sourceStats.validRows)} baris transaksi valid · Sumber: ${activeSourceName}`;
  $("reloadPublicBtn").disabled = false;
  $("fileInput").disabled = false;
  $("yearFilter").disabled = false;
  $("countryFilter").disabled = false;
  $("resetFilters").disabled = false;

  const firstDate = sourceStats.minDate
    ? sourceStats.minDate.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
    : "—";
  const lastDate = sourceStats.maxDate
    ? sourceStats.maxDate.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
    : "—";

  $("dataFootnote").textContent =
    `Dibaca ${formatNumber(sourceStats.sourceRows)} baris; ${formatNumber(sourceStats.cancelledRows)} baris invoice pembatalan dikeluarkan; ` +
    `${formatNumber(sourceStats.invalidRows)} baris tidak valid dikeluarkan; ${formatNumber(sourceStats.returnRows)} baris retur dipertahankan. ` +
    `Periode transaksi yang terbaca: ${firstDate} – ${lastDate}.`;

  renderDashboard();
}

function populateFilters() {
  const years = [...new Set([...groupStore.values()].map((group) => group.year))].sort();
  const countries = [...new Set([...groupStore.values()].map((group) => group.country))].sort();

  $("yearFilter").innerHTML =
    '<option value="all">Semua tahun</option>' +
    years.map((year) => `<option value="${escapeHtml(year)}">${escapeHtml(year)}</option>`).join("");

  $("countryFilter").innerHTML =
    '<option value="all">Semua negara</option>' +
    countries.map((country) => `<option value="${escapeHtml(country)}">${escapeHtml(country)}</option>`).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function collectFilteredData() {
  const selectedYear = $("yearFilter").value;
  const selectedCountry = $("countryFilter").value;

  const result = {
    revenue: 0,
    quantity: 0,
    validRows: 0,
    returnRows: 0,
    invoices: new Set(),
    customers: new Set(),
    products: new Map(),
    months: new Map(),
    countries: new Map()
  };

  for (const group of groupStore.values()) {
    if (selectedYear !== "all" && group.year !== selectedYear) continue;
    if (selectedCountry !== "all" && group.country !== selectedCountry) continue;

    result.revenue += group.revenue;
    result.quantity += group.quantity;
    result.validRows += group.validRows;
    result.returnRows += group.returnRows;
    group.invoices.forEach((value) => result.invoices.add(value));
    group.customers.forEach((value) => result.customers.add(value));

    for (const [product, revenue] of group.products) {
      result.products.set(product, (result.products.get(product) || 0) + revenue);
    }
    for (const [month, revenue] of group.months) {
      result.months.set(month, (result.months.get(month) || 0) + revenue);
    }
    result.countries.set(group.country, (result.countries.get(group.country) || 0) + group.revenue);
  }

  return result;
}

function updateChart(key, canvasId, config) {
  if (dashboardCharts[key]) {
    dashboardCharts[key].data.labels = config.data.labels;
    dashboardCharts[key].data.datasets = config.data.datasets;
    dashboardCharts[key].options = config.options;
    dashboardCharts[key].update();
  } else {
    dashboardCharts[key] = new Chart($(canvasId), config);
  }
}

function renderDashboard() {
  const data = collectFilteredData();

  if (!data.validRows) {
    $("totalRevenue").textContent = formatGBP(0);
    $("invoiceCount").textContent = "0";
    $("quantitySold").textContent = "0";
    $("customerCount").textContent = "0";
    $("revenueNote").textContent = "Tidak ada transaksi pada filter ini";
    $("insightText").textContent = "Tidak ada transaksi yang sesuai dengan kombinasi filter tahun dan negara yang dipilih.";
    destroyCharts();
    return;
  }

  $("totalRevenue").textContent = formatGBP(data.revenue);
  $("invoiceCount").textContent = formatNumber(data.invoices.size);
  $("quantitySold").textContent = formatNumber(data.quantity);
  $("customerCount").textContent = formatNumber(data.customers.size);
  $("revenueNote").textContent = `${formatNumber(data.validRows)} baris transaksi valid · GBP`;

  const monthlyEntries = [...data.months.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const monthLabels = monthlyEntries.map(([key]) => {
    const [year, month] = key.split("-");
    return `${MONTHS_ID[Number(month) - 1]} ${year}`;
  });
  const monthValues = monthlyEntries.map(([, revenue]) => revenue);

  updateChart("line", "lineChart", {
    type: "line",
    data: {
      labels: monthLabels,
      datasets: [{
        label: "Nilai penjualan bersih",
        data: monthValues,
        borderColor: "#7868ef",
        backgroundColor: "rgba(120, 104, 239, 0.13)",
        fill: true,
        tension: 0.35,
        borderWidth: 3,
        pointRadius: 3,
        pointHoverRadius: 6,
        pointBackgroundColor: "#ffffff",
        pointBorderColor: "#7868ef",
        pointBorderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (context) => ` ${formatGBP(context.parsed.y)}` } }
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { maxRotation: 45, minRotation: 0 } },
        y: {
          beginAtZero: true,
          grid: { color: "#edf0f6" },
          border: { display: false },
          ticks: { callback: formatGBPCompact, maxTicksLimit: 6 }
        }
      }
    }
  });

  const topProducts = [...data.products.entries()]
    .filter(([, revenue]) => Number.isFinite(revenue))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .reverse();

  updateChart("bar", "barChart", {
    type: "bar",
    data: {
      labels: topProducts.map(([product]) => product),
      datasets: [{
        label: "Nilai penjualan bersih",
        data: topProducts.map(([, revenue]) => revenue),
        backgroundColor: topProducts.map((_, index) =>
          index === topProducts.length - 1 ? "#7868ef" : "#8e9cf3"
        ),
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 19
      }]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (context) => ` ${formatGBP(context.parsed.x)}` } }
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: "#edf0f6" },
          border: { display: false },
          ticks: { callback: formatGBPCompact, maxTicksLimit: 5 }
        },
        y: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 9 } } }
      }
    }
  });

  const countryEntries = [...data.countries.entries()].sort((a, b) => b[1] - a[1]);
  const topCountries = countryEntries.slice(0, 5);
  const otherRevenue = countryEntries.slice(5).reduce((sum, [, value]) => sum + value, 0);
  const pieLabels = topCountries.map(([country]) => country);
  const pieValues = topCountries.map(([, revenue]) => revenue);
  if (otherRevenue > 0) {
    pieLabels.push("Negara lainnya");
    pieValues.push(otherRevenue);
  }

  updateChart("pie", "pieChart", {
    type: "pie",
    data: {
      labels: pieLabels,
      datasets: [{
        data: pieValues,
        backgroundColor: ["#7868ef", "#4d9bf4", "#f2a04b", "#27b98a", "#e17b9b", "#a8b2ca"],
        borderColor: "#ffffff",
        borderWidth: 3,
        hoverOffset: 7
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: "bottom",
          labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 7, padding: 13, font: { size: 9 } }
        },
        tooltip: {
          callbacks: {
            label: (context) => {
              const percentage = data.revenue ? (context.parsed / data.revenue) * 100 : 0;
              return ` ${context.label}: ${formatGBP(context.parsed)} (${percentage.toFixed(1)}%)`;
            }
          }
        }
      }
    }
  });

  updateInsights(data, monthlyEntries, topProducts, countryEntries);

  const yearText = $("yearFilter").value === "all" ? "Semua tahun" : $("yearFilter").value;
  const countryText = $("countryFilter").value === "all" ? "Semua negara" : $("countryFilter").value;
  $("periodBadge").innerHTML = `<span class="status-dot"></span> ${escapeHtml(yearText.toUpperCase())}`;
  $("dataFootnote").dataset.filter = `${yearText} · ${countryText}`;
}

function updateInsights(data, monthlyEntries, topProducts, countryEntries) {
  const bestMonth = [...monthlyEntries].sort((a, b) => b[1] - a[1])[0];
  const bestProduct = [...topProducts].reverse()[0];
  const bestCountry = countryEntries[0];

  const parts = [];
  if (bestMonth) {
    const [year, month] = bestMonth[0].split("-");
    parts.push(`Bulan dengan nilai penjualan tertinggi adalah ${MONTHS_ID[Number(month) - 1]} ${year} (${formatGBP(bestMonth[1])}).`);
  }
  if (bestProduct) {
    parts.push(`Produk dengan nilai penjualan tertinggi adalah ${bestProduct[0]} (${formatGBP(bestProduct[1])}).`);
  }
  if (bestCountry) {
    parts.push(`Kontribusi negara terbesar berasal dari ${bestCountry[0]} (${formatGBP(bestCountry[1])}).`);
  }
  parts.push(`Analisis mencakup ${formatNumber(data.invoices.size)} invoice unik dan ${formatNumber(data.customers.size)} pelanggan dengan ID yang tercatat.`);
  $("insightText").textContent = parts.join(" ");
}

function loadPublicDataset() {
  processCsvStream(PUBLIC_CSV_URL, true, "UCI Online Retail (CSV mirror)");
}

$("reloadPublicBtn").addEventListener("click", loadPublicDataset);

$("fileInput").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  const extension = file.name.split(".").pop().toLowerCase();
  if (extension === "csv") {
    processCsvStream(file, false, file.name);
  } else if (["xlsx", "xls"].includes(extension)) {
    await processExcelFile(file);
  } else {
    setError("Format file tidak didukung. Gunakan CSV, XLSX, atau XLS.");
  }
  event.target.value = "";
});

$("yearFilter").addEventListener("change", renderDashboard);
$("countryFilter").addEventListener("change", renderDashboard);

$("resetFilters").addEventListener("click", () => {
  $("yearFilter").value = "all";
  $("countryFilter").value = "all";
  renderDashboard();
});

// Interaksi sidebar: menu aktif mengikuti bagian yang dipilih.
const sidebarLinks = document.querySelectorAll(".menu-item");
sidebarLinks.forEach((link) => {
  link.addEventListener("click", () => {
    sidebarLinks.forEach((item) => {
      item.classList.remove("active");
      item.removeAttribute("aria-current");
    });
    link.classList.add("active");
    link.setAttribute("aria-current", "page");
  });
});

// Muat dataset publik saat halaman pertama kali dibuka.
loadPublicDataset();
