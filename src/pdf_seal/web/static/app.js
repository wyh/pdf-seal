const MM_TO_PT = 72 / 25.4;
const BASE_PX_PER_PT = 1.22;

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";
}

const DEFAULT_ANCHOR_KEYWORDS = [
  "甲方（盖章）",
  "甲方(盖章)",
  "乙方（盖章）",
  "乙方(盖章)",
  "丙方（盖章）",
  "丙方(盖章)",
  "甲方（签章）",
  "甲方(签章)",
  "乙方（签章）",
  "乙方(签章)",
  "甲方（签字）",
  "甲方(签字)",
  "乙方（签字）",
  "乙方(签字)",
  "单位盖章",
  "公司盖章",
  "加盖公章",
  "法定代表人或授权代表（签章）",
  "盖章处",
  "签章处",
  "签字处",
  "签名处",
  "用章处",
  "（盖章）",
  "(盖章)",
  "（签章）",
  "(签章)",
  "（签字）",
  "(签字)",
  "（公章）",
  "(公章)",
  "签章",
  "签字",
  "签名",
  "盖章",
  "公章",
];

const COMPANY_NAME_RE =
  /[\u4e00-\u9fa5A-Za-z0-9·()（）]{2,36}(?:有限责任公司|股份有限公司|集团有限公司|科技有限公司|有限公司|分公司)/g;
const LEADING_ROLE_PREFIX_RE =
  /^(?:甲方|乙方|丙方|丁方|委托方|受托方|采购方|供应方|买方|卖方|发包人|承包人|出租方|承租方|承建方|建设方|单位名称|公司名称|企业名称|开户名称|名称|单位|签章|盖章|公章|经办人|签署方|合作方)(?:[（(][^）)]{1,12}[）)])?[：:\s]*/;

const state = {
  seals: [],
  sealBytesCache: new Map(),
  sealUrlCache: new Map(),
  sealImageCache: new Map(),
  activeSealId: null,
  docId: null,
  filename: "",
  pdfBytes: null,
  pdfDoc: null,
  renderTask: null,
  detection: null,
  currentPage: 1,
  zoom: 1,
  stamps: [],
  selectedStampId: null,
  draggingSealId: null,
  showCandidates: false,
  clickToStamp: false,
  watermark: {
    enabled: false,
    text: "内部资料 严禁外传",
    mode: "tiled",
    font_size: 28,
    angle_deg: -30,
    opacity: 0.14,
    color: "#64748B",
    spacing_x: 220,
    spacing_y: 160,
    pages: "all",
  },
  straddle: {
    enabled: false,
    seal_id: "",
    y_ratio: 0.55,
    diameter_mm: 42,
    opacity: 0.9,
    edge: "right",
    pages: "all",
  },
};

const els = {
  pdfFileInput: document.getElementById("pdfFileInput"),
  btnServerPreview: document.getElementById("btnServerPreview"),
  btnExportPdf: document.getElementById("btnExportPdf"),
  sealList: document.getElementById("sealList"),
  btnOpenAddSeal: document.getElementById("btnOpenAddSeal"),
  detectedCompanyChips: document.getElementById("detectedCompanyChips"),
  specifiedCompanyInput: document.getElementById("specifiedCompanyInput"),
  specifiedSealSelect: document.getElementById("specifiedSealSelect"),
  placementAlignSelect: document.getElementById("placementAlignSelect"),
  btnRedetectCompany: document.getElementById("btnRedetectCompany"),
  btnStampSpecifiedCompany: document.getElementById("btnStampSpecifiedCompany"),
  customKeywordInput: document.getElementById("customKeywordInput"),
  btnRedetectAll: document.getElementById("btnRedetectAll"),
  btnAutoPlaceAll: document.getElementById("btnAutoPlaceAll"),
  btnClearStamps: document.getElementById("btnClearStamps"),
  candidateCount: document.getElementById("candidateCount"),
  candidateList: document.getElementById("candidateList"),
  btnPrevPage: document.getElementById("btnPrevPage"),
  btnNextPage: document.getElementById("btnNextPage"),
  pageIndicator: document.getElementById("pageIndicator"),
  chkShowCandidates: document.getElementById("chkShowCandidates"),
  chkClickToStamp: document.getElementById("chkClickToStamp"),
  zoomSelect: document.getElementById("zoomSelect"),
  canvasViewport: document.getElementById("canvasViewport"),
  emptyDropzone: document.getElementById("emptyDropzone"),
  pageStage: document.getElementById("pageStage"),
  pageCanvas: document.getElementById("pageCanvas"),
  watermarkOverlay: document.getElementById("watermarkOverlay"),
  candidateOverlay: document.getElementById("candidateOverlay"),
  stampOverlay: document.getElementById("stampOverlay"),
  dragGhost: document.getElementById("dragGhost"),
  placedCount: document.getElementById("placedCount"),
  selectedStampPanel: document.getElementById("selectedStampPanel"),
  straddleEnabled: document.getElementById("straddleEnabled"),
  straddleSealSelect: document.getElementById("straddleSealSelect"),
  straddleEdge: document.getElementById("straddleEdge"),
  straddleDiameter: document.getElementById("straddleDiameter"),
  straddleYRatio: document.getElementById("straddleYRatio"),
  straddleYVal: document.getElementById("straddleYVal"),
  wmEnabled: document.getElementById("wmEnabled"),
  wmText: document.getElementById("wmText"),
  wmMode: document.getElementById("wmMode"),
  wmPages: document.getElementById("wmPages"),
  wmFontSize: document.getElementById("wmFontSize"),
  wmColor: document.getElementById("wmColor"),
  wmAngle: document.getElementById("wmAngle"),
  wmAngleVal: document.getElementById("wmAngleVal"),
  wmOpacity: document.getElementById("wmOpacity"),
  wmOpacityVal: document.getElementById("wmOpacityVal"),
  exportFilename: document.getElementById("exportFilename"),
  sealModal: document.getElementById("sealModal"),
  sealModalTitle: document.getElementById("sealModalTitle"),
  btnCloseSealModal: document.getElementById("btnCloseSealModal"),
  sealForm: document.getElementById("sealForm"),
  editSealId: document.getElementById("editSealId"),
  sealFileGroup: document.getElementById("sealFileGroup"),
  sealFileInput: document.getElementById("sealFileInput"),
  sealNameInput: document.getElementById("sealNameInput"),
  sealCompanyInput: document.getElementById("sealCompanyInput"),
  sealAliasesInput: document.getElementById("sealAliasesInput"),
  sealDiameterInput: document.getElementById("sealDiameterInput"),
  cleanBgGroup: document.getElementById("cleanBgGroup"),
  sealCleanBgInput: document.getElementById("sealCleanBgInput"),
  previewModal: document.getElementById("previewModal"),
  btnClosePreviewModal: document.getElementById("btnClosePreviewModal"),
  serverPreviewCanvas: document.getElementById("serverPreviewCanvas"),
  btnLogout: document.getElementById("btnLogout"),
  loginOverlay: document.getElementById("loginOverlay"),
  loginForm: document.getElementById("loginForm"),
  loginPasswordInput: document.getElementById("loginPasswordInput"),
  loginError: document.getElementById("loginError"),
  toast: document.getElementById("toast"),
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2800);
}

function getSeal(sealId) {
  return state.seals.find((s) => s.id === sealId) || state.seals[0] || null;
}

function pxPerPt() {
  return BASE_PX_PER_PT * state.zoom;
}

function currentPageMeta() {
  if (!state.detection) return null;
  return state.detection.pages.find((p) => p.page === state.currentPage) || null;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- Local Browser Seal Store (IndexedDB) & Image Preprocessing ---
const SEAL_DB_NAME = "pdf-seal-local";
const SEAL_STORE_NAME = "seals";
const SEED_FLAG_KEY = "pdf_seal_seeded_v1";

function openSealDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SEAL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SEAL_STORE_NAME)) {
        db.createObjectStore(SEAL_STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAllSeals() {
  const db = await openSealDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEAL_STORE_NAME, "readonly");
    const req = tx.objectStore(SEAL_STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutSeal(record) {
  const db = await openSealDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEAL_STORE_NAME, "readwrite");
    tx.objectStore(SEAL_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDeleteSeal(sealId) {
  const db = await openSealDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEAL_STORE_NAME, "readwrite");
    tx.objectStore(SEAL_STORE_NAME).delete(sealId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function cacheSealAssets(seal) {
  const bytes = seal.png_bytes instanceof Uint8Array ? seal.png_bytes : new Uint8Array(seal.png_bytes);
  state.sealBytesCache.set(seal.id, bytes);
  if (!state.sealUrlCache.has(seal.id)) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    state.sealUrlCache.set(seal.id, url);
  }
}

function getSealUrl(sealId) {
  return state.sealUrlCache.get(sealId) || "";
}

async function fetchSeals() {
  let records = await idbGetAllSeals();
  if (records.length === 0 && localStorage.getItem(SEED_FLAG_KEY) !== "1") {
    try {
      const res = await fetch("/demo_seal.png");
      if (res.ok) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const demoRecord = {
          id: "demo_seal",
          name: "示例公章",
          company_name: "示例信息科技有限公司",
          aliases: ["示例信息科技", "示例科技", "DEMO-00000001"],
          default_diameter_mm: 42.0,
          image_width: bmp.width,
          image_height: bmp.height,
          png_bytes: bytes,
        };
        bmp.close();
        await idbPutSeal(demoRecord);
        localStorage.setItem(SEED_FLAG_KEY, "1");
        records = [demoRecord];
      }
    } catch (err) {
      console.warn("Seed demo seal skipped:", err);
    }
  }

  state.seals = records;
  for (const seal of state.seals) {
    cacheSealAssets(seal);
  }
  if (!state.activeSealId || !state.seals.some((s) => s.id === state.activeSealId)) {
    state.activeSealId = state.seals[0]?.id || null;
  }
  if (!state.straddle.seal_id && state.seals[0]) {
    state.straddle.seal_id = state.seals[0].id;
  }
  renderSeals();
  renderSealSelects();
}

async function getSealPngBytes(sealId) {
  if (state.sealBytesCache.has(sealId)) {
    return state.sealBytesCache.get(sealId);
  }
  const seal = getSeal(sealId);
  if (seal && seal.png_bytes) {
    cacheSealAssets(seal);
    return state.sealBytesCache.get(sealId);
  }
  throw new Error(`未找到印章 (${sealId})`);
}

async function getSealHtmlImage(sealId) {
  if (state.sealImageCache.has(sealId)) {
    return state.sealImageCache.get(sealId);
  }
  await getSealPngBytes(sealId);
  const url = getSealUrl(sealId);
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = url;
  });
  state.sealImageCache.set(sealId, img);
  return img;
}

/**
 * Downscale oversized phone photos and cleanly remove white/paper background + tight crop
 * right in the browser before uploading over network/tunnel.
 */
async function preprocessSealUpload(file, cleanBackground) {
  const bitmap = await createImageBitmap(file);
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  if (cleanBackground) {
    let transparentCount = 0;
    let totalBright = 0;
    let lowChromaCount = 0;
    const total = w * h;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 200) transparentCount += 1;
      const mn = Math.min(r, g, b);
      const mx = Math.max(r, g, b);
      totalBright += (r + g + b) / 3;
      if (mx - mn < 32) lowChromaCount += 1;
    }

    if (transparentCount <= total * 0.15) {
      const avgBright = totalBright / total;
      const isPaperPhoto = avgBright < 215 && lowChromaCount > total * 0.92;
      if (isPaperPhoto) {
        // Local box-averaged illumination subtraction for gray paper signature photos
        const gray = new Float32Array(total);
        for (let idx = 0, p = 0; idx < total; idx += 1, p += 4) {
          gray[idx] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        }
        const radius = Math.max(18, Math.round(Math.min(w, h) * 0.045));
        const bg = boxBlurGray(gray, w, h, radius);
        for (let idx = 0, p = 0; idx < total; idx += 1, p += 4) {
          const diff = bg[idx] - gray[idx];
          const norm = Math.max(0, Math.min(1, (diff - 12) / 30));
          const alpha = Math.round(Math.pow(norm, 0.78) * 255);
          data[p] = 24;
          data[p + 1] = 24;
          data[p + 2] = 27;
          data[p + 3] = alpha;
        }
      } else {
        const threshold = 232;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          const brightness = Math.min(r, g, b);
          const chroma = Math.max(r, g, b) - brightness;
          if (brightness >= threshold && chroma < 30) {
            data[i + 3] = 0;
          } else if (brightness >= threshold - 25 && chroma < 35) {
            const factor = Math.max(0, Math.min(1, (threshold - brightness) / 25));
            data[i + 3] = Math.round(a * factor);
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }
  }

  // Tight crop around non-transparent pixels
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  const croppedData = ctx.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (croppedData[(y * w + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  let outCanvas = canvas;
  if (maxX >= minX && maxY >= minY) {
    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    outCanvas = document.createElement("canvas");
    outCanvas.width = cw;
    outCanvas.height = ch;
    outCanvas.getContext("2d").drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
  }

  const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, "image/png"));
  return blob;
}

function boxBlurGray(src, w, h, radius) {
  // Two-pass separable O(w*h) running sum blur
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x += 1) {
      sum += src[rowOff + x];
      count += 1;
    }
    for (let x = 0; x < w; x += 1) {
      tmp[rowOff + x] = sum / count;
      const removeIdx = x - radius;
      const addIdx = x + radius + 1;
      if (removeIdx >= 0) {
        sum -= src[rowOff + removeIdx];
        count -= 1;
      }
      if (addIdx < w) {
        sum += src[rowOff + addIdx];
        count += 1;
      }
    }
  }
  for (let x = 0; x < w; x += 1) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y += 1) {
      sum += tmp[y * w + x];
      count += 1;
    }
    for (let y = 0; y < h; y += 1) {
      dst[y * w + x] = sum / count;
      const removeIdx = y - radius;
      const addIdx = y + radius + 1;
      if (removeIdx >= 0) {
        sum -= tmp[removeIdx * w + x];
        count -= 1;
      }
      if (addIdx < h) {
        sum += tmp[addIdx * w + x];
        count += 1;
      }
    }
  }
  return dst;
}

function renderSeals() {
  els.sealList.innerHTML = "";
  if (state.seals.length === 0) {
    els.sealList.innerHTML = '<div class="muted-empty">暂无印章或签名，请点击右上角「+ 上传」添加</div>';
    return;
  }
  for (const seal of state.seals) {
    const card = document.createElement("div");
    card.className = `seal-card${seal.id === state.activeSealId ? " active" : ""}`;
    card.draggable = true;
    card.title = "按住拖拽到右侧 PDF 页面，或双击放到页面中央";
    card.innerHTML = `
      <img class="seal-thumb" src="${getSealUrl(seal.id)}" alt="${escapeHtml(seal.name)}" draggable="false" />
      <div class="seal-meta">
        <div class="seal-name">${escapeHtml(seal.name)}</div>
        <div class="seal-company" title="${escapeHtml(seal.company_name || "")}">
          ${escapeHtml(seal.company_name || "未绑定公司名称")}
        </div>
      </div>
      <div class="seal-actions">
        <button class="btn btn-xs btn-ghost" data-edit="${seal.id}" title="编辑名称">编辑</button>
        <button class="btn btn-xs btn-ghost" data-del="${seal.id}" title="删除">删</button>
      </div>
    `;
    card.addEventListener("dragstart", (e) => {
      state.draggingSealId = seal.id;
      state.activeSealId = seal.id;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("application/x-seal-id", seal.id);
      }
    });
    card.addEventListener("dragend", () => {
      state.draggingSealId = null;
      els.dragGhost.classList.add("hidden");
    });
    card.addEventListener("dblclick", () => {
      const meta = currentPageMeta();
      if (!meta || !state.pdfDoc) return;
      addStampAt(seal, meta.width_pt / 2, meta.height_pt / 2);
      showToast(`已将「${seal.name}」放到第 ${state.currentPage} 页中央，可拖拽调整`);
    });
    card.addEventListener("click", (e) => {
      if (e.target.dataset.edit) {
        e.stopPropagation();
        openEditSealModal(seal);
        return;
      }
      if (e.target.dataset.del) {
        e.stopPropagation();
        deleteSeal(seal.id);
        return;
      }
      state.activeSealId = seal.id;
      if (seal.company_name && !els.specifiedCompanyInput.value.trim()) {
        els.specifiedCompanyInput.value = seal.company_name;
      }
      els.specifiedSealSelect.value = seal.id;
      renderSeals();
    });
    els.sealList.appendChild(card);
  }
}

function renderSealSelects() {
  const optionsHtml = state.seals
    .map(
      (s) =>
        `<option value="${s.id}">${escapeHtml(s.name)}${s.company_name ? " - " + escapeHtml(s.company_name) : ""}</option>`
    )
    .join("");
  els.specifiedSealSelect.innerHTML = optionsHtml;
  els.straddleSealSelect.innerHTML = optionsHtml;
  if (state.activeSealId) els.specifiedSealSelect.value = state.activeSealId;
  if (state.straddle.seal_id) els.straddleSealSelect.value = state.straddle.seal_id;
}

function matchSealByCompanyName(companyName) {
  const clean = (companyName || "").replace(/\s+/g, "");
  if (!clean) return null;
  let best = null;
  let bestScore = 0;
  for (const s of state.seals) {
    const terms = [s.company_name, ...(s.aliases || []), s.name].filter(Boolean);
    for (const t of terms) {
      const tc = t.replace(/\s+/g, "");
      if (!tc) continue;
      if (tc === clean) return s;
      if (tc.includes(clean) || clean.includes(tc)) {
        if (tc.length > bestScore) {
          bestScore = tc.length;
          best = s;
        }
      }
    }
  }
  return best;
}

// --- Client-Side PDF Loading & Text/Position Detection ---
async function uploadPdfFile(file) {
  if (!file) return;
  showToast("正在本地解析 PDF...");
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const pdfDoc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    state.pdfBytes = bytes;
    state.pdfDoc = pdfDoc;
    state.docId = `local_${Date.now()}`;
    state.filename = file.name || "document.pdf";
    state.currentPage = 1;
    state.stamps = [];
    state.selectedStampId = null;

    const stem = state.filename.replace(/\.pdf$/i, "");
    els.exportFilename.value = `${stem}_signed.pdf`;

    state.detection = await detectPositionsInBrowser(pdfDoc);

    if (state.detection.detected_companies.length > 0) {
      const firstCompany = state.detection.detected_companies[0];
      els.specifiedCompanyInput.value = firstCompany;
      const matched = matchSealByCompanyName(firstCompany);
      if (matched) {
        els.specifiedSealSelect.value = matched.id;
        state.activeSealId = matched.id;
        renderSeals();
      }
    }

    updateControlEnablement();
    renderDetectionPanel();
    await renderCurrentPage();
    showToast(`已打开 ${state.filename}（${pdfDoc.numPages} 页，本地秒开）`);
  } catch (err) {
    console.error(err);
    showToast(`PDF 解析失败: ${err.message || err}`);
  }
}

function boxesOverlap(a, b, threshold = 0.55) {
  const ix0 = Math.max(a[0], b[0]);
  const iy0 = Math.max(a[1], b[1]);
  const ix1 = Math.min(a[2], b[2]);
  const iy1 = Math.min(a[3], b[3]);
  if (ix1 <= ix0 || iy1 <= iy0) return false;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
  return inter / Math.min(areaA, areaB) >= threshold;
}

function cleanCompanyMatch(raw) {
  let cleaned = raw.replace(/^[ ：:，,、；;|/\t（）()]+|[ ：:，,、；;|/\t（）()]+$/g, "");
  while (true) {
    const next = cleaned.replace(LEADING_ROLE_PREFIX_RE, "").replace(/^[ ：:，,、；;|/\t]+|[ ：:，,、；;|/\t]+$/g, "");
    if (next === cleaned) break;
    cleaned = next;
  }
  if ((cleaned.startsWith("（") && !cleaned.endsWith("）")) || (cleaned.startsWith("(") && !cleaned.endsWith(")"))) {
    cleaned = cleaned.slice(1);
  }
  return cleaned.trim();
}

function findAllSubstrings(text, query) {
  const res = [];
  if (!query) return res;
  let pos = 0;
  while (true) {
    const idx = text.indexOf(query, pos);
    if (idx === -1) break;
    res.push([idx, idx + query.length]);
    pos = idx + query.length;
  }
  return res;
}

function unionBoxes(boxes) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    if (b[0] < x0) x0 = b[0];
    if (b[1] < y0) y0 = b[1];
    if (b[2] > x1) x1 = b[2];
    if (b[3] > y1) y1 = b[3];
  }
  return [
    Math.round(x0 * 100) / 100,
    Math.round(y0 * 100) / 100,
    Math.round(x1 * 100) / 100,
    Math.round(y1 * 100) / 100,
  ];
}

async function extractLinesFromPdfJs(pdfDoc) {
  const pagesMeta = [];
  const allLines = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    pagesMeta.push({
      page: pageNum,
      width_pt: Math.round(viewport.width * 100) / 100,
      height_pt: Math.round(viewport.height * 100) / 100,
      width_mm: Math.round((viewport.width * 25.4 / 72) * 100) / 100,
      height_mm: Math.round((viewport.height * 25.4 / 72) * 100) / 100,
    });

    const tc = await page.getTextContent();
    const rawItems = [];
    for (const item of tc.items) {
      if (!item.str || !item.str.trim()) continue;
      const tx = window.pdfjsLib.Util.transform(viewport.transform, item.transform);
      const x0 = tx[4];
      const yBase = tx[5];
      const fontH = Math.max(8, item.height || Math.hypot(tx[2], tx[3]) || 12);
      const w = Math.max(2, item.width || fontH * item.str.length * 0.6);
      rawItems.push({
        str: item.str,
        x0,
        yBase,
        bbox: [x0, yBase - fontH * 0.85, x0 + w, yBase + fontH * 0.15],
        fontH,
      });
    }

    rawItems.sort((a, b) => a.yBase - b.yBase || a.x0 - b.x0);
    const lines = [];
    for (const it of rawItems) {
      const target = lines.find((ln) => Math.abs(ln.yBase - it.yBase) <= Math.max(4, it.fontH * 0.45));
      if (target) {
        target.items.push(it);
      } else {
        lines.push({ yBase: it.yBase, items: [it] });
      }
    }

    for (const ln of lines) {
      ln.items.sort((a, b) => a.x0 - b.x0);
      const fullText = ln.items.map((it) => it.str).join(" ").trim();
      let compactText = "";
      const compactBoxes = [];
      for (const it of ln.items) {
        const chars = Array.from(it.str);
        const step = (it.bbox[2] - it.bbox[0]) / Math.max(1, chars.length);
        for (let i = 0; i < chars.length; i += 1) {
          const ch = chars[i];
          if (!/\s/.test(ch)) {
            compactText += ch;
            compactBoxes.push([
              it.bbox[0] + i * step,
              it.bbox[1],
              it.bbox[0] + (i + 1) * step,
              it.bbox[3],
            ]);
          }
        }
      }
      if (!compactText) continue;
      allLines.push({
        page: pageNum,
        full_text: fullText,
        compact_text: compactText,
        compact_bboxes: compactBoxes,
        bbox: unionBoxes(compactBoxes),
      });
    }
  }
  return { pagesMeta, allLines };
}

async function detectPositionsInBrowser(pdfDoc, targetCompanies = [], keywords = [], includeDefaultAnchors = true) {
  const { pagesMeta, allLines } = await extractLinesFromPdfJs(pdfDoc);
  const discoveredCompanies = [];
  const seenCompanies = new Set();
  const candidates = [];
  let seq = 0;

  const nextId = (prefix) => `${prefix}_${++seq}`;
  const registerCompany = (name) => {
    if (name && !seenCompanies.has(name)) {
      seenCompanies.add(name);
      discoveredCompanies.push(name);
    }
  };
  const addCandidate = (cand) => {
    for (const existing of candidates) {
      if (existing.page === cand.page && existing.kind === cand.kind && boxesOverlap(existing.bbox, cand.bbox, 0.55)) {
        if (cand.matched_text.length > existing.matched_text.length) {
          existing.matched_text = cand.matched_text;
          existing.bbox = cand.bbox;
          existing.suggested_seal_id = cand.suggested_seal_id || existing.suggested_seal_id;
          existing.suggested_company_name = cand.suggested_company_name || existing.suggested_company_name;
        }
        return;
      }
    }
    candidates.push(cand);
  };

  // 1. User-specified companies
  const specifiedClean = targetCompanies.map((c) => c.replace(/\s+/g, "")).filter(Boolean);
  for (const line of allLines) {
    for (const query of specifiedClean) {
      for (const [s, e] of findAllSubstrings(line.compact_text, query)) {
        const bbox = unionBoxes(line.compact_bboxes.slice(s, e));
        const seal = matchSealByCompanyName(query);
        registerCompany(query);
        addCandidate({
          id: nextId("company"),
          page: line.page,
          kind: "company",
          matched_text: query,
          context_text: line.full_text,
          bbox,
          suggested_seal_id: seal ? seal.id : null,
          suggested_company_name: query,
          score: 1.0,
        });
      }
    }
  }

  // 2. Registered seal company names & aliases
  for (const line of allLines) {
    for (const seal of state.seals) {
      const terms = [seal.company_name, ...(seal.aliases || [])].filter(Boolean);
      for (const term of terms) {
        const cleanTerm = term.replace(/\s+/g, "");
        if (cleanTerm.length < 2) continue;
        for (const [s, e] of findAllSubstrings(line.compact_text, cleanTerm)) {
          const bbox = unionBoxes(line.compact_bboxes.slice(s, e));
          const compName = seal.company_name || cleanTerm;
          registerCompany(compName);
          addCandidate({
            id: nextId("company"),
            page: line.page,
            kind: "company",
            matched_text: cleanTerm,
            context_text: line.full_text,
            bbox,
            suggested_seal_id: seal.id,
            suggested_company_name: compName,
            score: 0.98,
          });
        }
      }
    }
  }

  // 3. Auto-discover Chinese company names via regex
  for (const line of allLines) {
    const segments = line.compact_text.split(/[：:、，,；;|\t]/);
    let offset = 0;
    for (const seg of segments) {
      const segStart = line.compact_text.indexOf(seg, offset);
      if (segStart === -1) continue;
      offset = segStart + seg.length;
      COMPANY_NAME_RE.lastIndex = 0;
      let m;
      while ((m = COMPANY_NAME_RE.exec(seg)) !== null) {
        const cleaned = cleanCompanyMatch(m[0]);
        if (cleaned.length < 4) continue;
        const relIdx = m[0].indexOf(cleaned);
        if (relIdx === -1) continue;
        const absStart = segStart + m.index + relIdx;
        const absEnd = absStart + cleaned.length;
        if (absEnd > line.compact_bboxes.length) continue;
        const bbox = unionBoxes(line.compact_bboxes.slice(absStart, absEnd));
        const seal = matchSealByCompanyName(cleaned);
        registerCompany(cleaned);
        addCandidate({
          id: nextId("company"),
          page: line.page,
          kind: "company",
          matched_text: cleaned,
          context_text: line.full_text,
          bbox,
          suggested_seal_id: seal ? seal.id : null,
          suggested_company_name: cleaned,
          score: seal ? 0.92 : 0.85,
        });
      }
    }
  }

  // 4. Anchor keywords & custom keywords
  const searchAnchors = [];
  for (const kw of keywords) {
    const cleanKw = kw.replace(/\s+/g, "");
    if (cleanKw) searchAnchors.push([cleanKw, "custom"]);
  }
  if (includeDefaultAnchors) {
    for (const kw of DEFAULT_ANCHOR_KEYWORDS) {
      searchAnchors.push([kw, "anchor"]);
    }
  }
  searchAnchors.sort((a, b) => b[0].length - a[0].length);

  for (let i = 0; i < allLines.length; i += 1) {
    const line = allLines[i];
    const matchedSpans = [];
    for (const [kw, kind] of searchAnchors) {
      for (const [s, e] of findAllSubstrings(line.compact_text, kw)) {
        if (matchedSpans.some(([ms, me]) => !(e <= ms || s >= me))) continue;
        matchedSpans.push([s, e]);
        const bbox = unionBoxes(line.compact_bboxes.slice(s, e));
        let suggestedSeal = matchSealByCompanyName(line.compact_text);
        if (!suggestedSeal) {
          for (let j = Math.max(0, i - 2); j <= Math.min(allLines.length - 1, i + 2); j += 1) {
            const nb = allLines[j];
            if (nb.page !== line.page) continue;
            if (Math.abs(nb.bbox[0] - line.bbox[0]) < 220 && Math.abs(nb.bbox[1] - line.bbox[1]) < 90) {
              const sMatch = matchSealByCompanyName(nb.compact_text);
              if (sMatch) {
                suggestedSeal = sMatch;
                break;
              }
            }
          }
        }
        addCandidate({
          id: nextId(kind),
          page: line.page,
          kind,
          matched_text: kw,
          context_text: line.full_text,
          bbox,
          suggested_seal_id: suggestedSeal ? suggestedSeal.id : null,
          suggested_company_name: suggestedSeal ? suggestedSeal.company_name : null,
          score: kind === "custom" ? 0.9 : 0.8,
        });
      }
    }
  }

  candidates.sort((a, b) => a.page - b.page || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  return {
    page_count: pdfDoc.numPages,
    pages: pagesMeta,
    detected_companies: discoveredCompanies,
    candidates,
  };
}

function updateControlEnablement() {
  const hasDoc = Boolean(state.pdfDoc);
  els.btnServerPreview.disabled = !hasDoc;
  els.btnExportPdf.disabled = !hasDoc;
  els.btnRedetectCompany.disabled = !hasDoc;
  els.btnStampSpecifiedCompany.disabled = !hasDoc;
  els.btnRedetectAll.disabled = !hasDoc;
  els.btnAutoPlaceAll.disabled = !hasDoc;
  els.btnClearStamps.disabled = !hasDoc || state.stamps.length === 0;
  els.btnPrevPage.disabled = !hasDoc || state.currentPage <= 1;
  els.btnNextPage.disabled = !hasDoc || !state.detection || state.currentPage >= state.detection.page_count;
}

async function runDetection(extraCompanies = []) {
  if (!state.pdfDoc) return null;
  const typedCompany = els.specifiedCompanyInput.value.trim();
  const targetCompanies = [...new Set([typedCompany, ...extraCompanies].filter(Boolean))];
  const keywords = els.customKeywordInput.value
    .replaceAll("，", ",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  state.detection = await detectPositionsInBrowser(state.pdfDoc, targetCompanies, keywords, true);
  renderDetectionPanel();
  renderCandidateOverlay();
  return state.detection;
}

function renderDetectionPanel() {
  if (!state.detection) return;
  const companies = state.detection.detected_companies || [];
  if (companies.length === 0) {
    els.detectedCompanyChips.innerHTML = '<span class="muted-empty">未自动识别到公司名称，请在下方手动指定</span>';
  } else {
    els.detectedCompanyChips.innerHTML = "";
    const curVal = els.specifiedCompanyInput.value.trim();
    for (const comp of companies) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `company-chip${curVal === comp ? " selected" : ""}`;
      chip.textContent = comp;
      chip.title = "点击选定该公司名称并匹配印章";
      chip.addEventListener("click", () => {
        els.specifiedCompanyInput.value = comp;
        const matched = matchSealByCompanyName(comp);
        if (matched) {
          els.specifiedSealSelect.value = matched.id;
          state.activeSealId = matched.id;
          renderSeals();
        }
        renderDetectionPanel();
      });
      els.detectedCompanyChips.appendChild(chip);
    }
  }

  const cands = state.detection.candidates || [];
  els.candidateCount.textContent = String(cands.length);
  if (cands.length === 0) {
    els.candidateList.innerHTML = '<div class="muted-empty">暂无候选位置，可尝试输入公司名或关键词重新扫描</div>';
    return;
  }

  els.candidateList.innerHTML = "";
  for (const cand of cands) {
    const item = document.createElement("div");
    item.className = "candidate-item";
    const badgeCls = cand.kind === "company" ? "badge-company" : cand.kind === "custom" ? "badge-custom" : "badge-anchor";
    const kindText = cand.kind === "company" ? "公司" : cand.kind === "custom" ? "关键词" : "签章处";
    const sealForCand = getSeal(cand.suggested_seal_id || els.specifiedSealSelect.value || state.activeSealId);
    item.innerHTML = `
      <div class="candidate-top">
        <div>
          <span class="badge ${badgeCls}">${kindText}</span>
          <strong>P${cand.page}</strong> · ${escapeHtml(cand.matched_text)}
        </div>
        <button class="btn btn-xs btn-primary" data-place="${cand.id}">在此盖章</button>
      </div>
      <div class="candidate-context">${escapeHtml(cand.context_text)}</div>
    `;
    item.addEventListener("click", async (e) => {
      if (e.target.dataset.place) {
        e.stopPropagation();
        await placeStampAtCandidate(cand, sealForCand?.id);
        return;
      }
      if (state.currentPage !== cand.page) {
        state.currentPage = cand.page;
        await renderCurrentPage();
      }
    });
    els.candidateList.appendChild(item);
  }
}

function computePlacementCoords(cand, diameterMm, align) {
  const [x0, y0, x1, y1] = cand.bbox;
  let cx = (x0 + x1) / 2;
  let cy = (y0 + y1) / 2;
  const radiusPt = (diameterMm * MM_TO_PT) / 2;
  if (align === "right") cx = x1 + radiusPt * 0.75;
  else if (align === "left") cx = x0 - radiusPt * 0.75;
  else if (align === "below") cy = y1 + radiusPt * 0.75;
  else if (align === "above") cy = y0 - radiusPt * 0.75;
  return { x_pt: cx, y_pt: cy };
}

async function placeStampAtCandidate(cand, sealIdOverride = null) {
  const seal = getSeal(sealIdOverride || cand.suggested_seal_id || state.activeSealId);
  if (!seal) {
    showToast("请先选择或上传一个印章");
    return;
  }
  const align = els.placementAlignSelect.value || "center";
  const diameter = seal.default_diameter_mm || 42;
  const { x_pt, y_pt } = computePlacementCoords(cand, diameter, align);
  const stampId = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  state.stamps.push({
    id: stampId,
    seal_id: seal.id,
    page: cand.page,
    x_pt,
    y_pt,
    diameter_mm: diameter,
    opacity: 0.9,
    rotation_deg: 0,
    company_name: cand.suggested_company_name || cand.matched_text,
  });
  state.selectedStampId = stampId;
  if (state.currentPage !== cand.page) {
    state.currentPage = cand.page;
    await renderCurrentPage();
  } else {
    renderStampOverlay();
  }
  renderSelectedStampPanel();
  updateControlEnablement();
}

async function stampForSpecifiedCompany() {
  const company = els.specifiedCompanyInput.value.trim();
  if (!company) {
    showToast("请先输入或点击选择一个公司名称");
    return;
  }
  const det = await runDetection([company]);
  if (!det) return;
  const compactTarget = company.replace(/\s+/g, "");
  const matches = det.candidates.filter(
    (c) =>
      c.matched_text.replace(/\s+/g, "").includes(compactTarget) ||
      compactTarget.includes(c.matched_text.replace(/\s+/g, ""))
  );
  if (matches.length === 0) {
    showToast(`未在 PDF 中找到「${company}」`);
    return;
  }
  const sealId = els.specifiedSealSelect.value || state.activeSealId;
  const align = els.placementAlignSelect.value || "center";
  const seal = getSeal(sealId);
  if (!seal) {
    showToast("请选择一个印章");
    return;
  }
  let added = 0;
  for (const cand of matches) {
    const { x_pt, y_pt } = computePlacementCoords(cand, seal.default_diameter_mm || 42, align);
    const id = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    state.stamps.push({
      id,
      seal_id: seal.id,
      page: cand.page,
      x_pt,
      y_pt,
      diameter_mm: seal.default_diameter_mm || 42,
      opacity: 0.9,
      rotation_deg: 0,
      company_name: company,
    });
    state.selectedStampId = id;
    added += 1;
  }
  state.currentPage = matches[0].page;
  await renderCurrentPage();
  renderSelectedStampPanel();
  updateControlEnablement();
  showToast(`已为「${company}」定位并添加 ${added} 处印章`);
}

async function autoPlaceAllMatched() {
  if (!state.detection) return;
  const cands = state.detection.candidates.filter((c) => c.suggested_seal_id);
  if (cands.length === 0) {
    showToast("未自动匹配到已绑定的印章，请指定公司名称或直接拖拽印章到页面");
    return;
  }
  const align = els.placementAlignSelect.value || "center";
  const companyCands = cands.filter((c) => c.kind === "company");
  const chosen = companyCands.length > 0 ? companyCands : cands;
  let count = 0;
  for (const cand of chosen) {
    const seal = getSeal(cand.suggested_seal_id);
    if (!seal) continue;
    const { x_pt, y_pt } = computePlacementCoords(cand, seal.default_diameter_mm || 42, align);
    const id = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    state.stamps.push({
      id,
      seal_id: seal.id,
      page: cand.page,
      x_pt,
      y_pt,
      diameter_mm: seal.default_diameter_mm || 42,
      opacity: 0.9,
      rotation_deg: 0,
      company_name: cand.suggested_company_name || cand.matched_text,
    });
    state.selectedStampId = id;
    count += 1;
  }
  state.currentPage = chosen[0].page;
  await renderCurrentPage();
  renderSelectedStampPanel();
  updateControlEnablement();
  showToast(`已自动加盖 ${count} 处匹配印章`);
}

async function renderCurrentPage() {
  const meta = currentPageMeta();
  if (!meta || !state.pdfDoc) return;
  els.emptyDropzone.classList.add("hidden");
  els.pageStage.classList.remove("hidden");

  const scale = pxPerPt();
  const stageW = meta.width_pt * scale;
  const stageH = meta.height_pt * scale;
  els.pageStage.style.width = `${stageW}px`;
  els.pageStage.style.height = `${stageH}px`;
  els.pageIndicator.textContent = `第 ${state.currentPage} / ${state.detection.page_count} 页`;

  updateControlEnablement();
  renderCandidateOverlay();
  renderWatermarkOverlay();
  renderStampOverlay();

  if (state.renderTask) {
    try {
      state.renderTask.cancel();
    } catch (_) {}
  }
  const page = await state.pdfDoc.getPage(state.currentPage);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: scale * dpr });
  els.pageCanvas.width = Math.round(viewport.width);
  els.pageCanvas.height = Math.round(viewport.height);
  const ctx = els.pageCanvas.getContext("2d");
  const task = page.render({ canvasContext: ctx, viewport });
  state.renderTask = task;
  try {
    await task.promise;
  } catch (err) {
    if (err?.name !== "RenderingCancelledException") {
      console.error(err);
    }
  }
}

function renderCandidateOverlay() {
  els.candidateOverlay.innerHTML = "";
  if (!state.detection || !state.showCandidates) return;
  els.candidateOverlay.classList.toggle("interactive", !state.clickToStamp);
  const scale = pxPerPt();
  const pageCands = state.detection.candidates.filter((c) => c.page === state.currentPage);
  for (const cand of pageCands) {
    const [x0, y0, x1, y1] = cand.bbox;
    const box = document.createElement("div");
    box.className = `candidate-box ${cand.kind}`;
    box.style.left = `${x0 * scale}px`;
    box.style.top = `${y0 * scale}px`;
    box.style.width = `${Math.max(12, (x1 - x0) * scale)}px`;
    box.style.height = `${Math.max(12, (y1 - y0) * scale)}px`;
    box.title = `点击在此盖章：${cand.matched_text}`;
    box.innerHTML = `<span class="candidate-label">${escapeHtml(cand.matched_text)}</span>`;
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      placeStampAtCandidate(cand);
    });
    els.candidateOverlay.appendChild(box);
  }
}

function parsePageSpecList(spec, pageCount) {
  if (pageCount <= 0) return [];
  const clean = (spec || "all").trim().toLowerCase();
  if (!clean || clean === "all" || clean === "*") {
    return Array.from({ length: pageCount }, (_, i) => i + 1);
  }
  if (clean === "first") return [1];
  if (clean === "last") return [pageCount];
  const pages = new Set();
  for (const part of clean.split(",")) {
    const p = part.trim();
    if (!p) continue;
    if (p.includes("-")) {
      const [a, b] = p.split("-").map((n) => parseInt(n.trim(), 10));
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const start = Math.max(1, Math.min(a, b));
        const end = Math.min(pageCount, Math.max(a, b));
        for (let k = start; k <= end; k += 1) pages.add(k);
      }
    } else {
      const n = parseInt(p, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= pageCount) pages.add(n);
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

function pageMatchesSpec(pageNum, spec, pageCount) {
  return parsePageSpecList(spec, pageCount).includes(pageNum);
}

function renderWatermarkOverlay() {
  els.watermarkOverlay.innerHTML = "";
  const meta = currentPageMeta();
  if (!meta || !state.watermark.enabled || !state.watermark.text.trim()) return;
  if (!pageMatchesSpec(state.currentPage, state.watermark.pages, state.detection.page_count)) return;

  const scale = pxPerPt();
  const pw = meta.width_pt;
  const ph = meta.height_pt;
  const centers = [];

  if (state.watermark.mode === "center") {
    centers.push([pw / 2, ph / 2]);
  } else {
    const sx = state.watermark.spacing_x;
    const sy = state.watermark.spacing_y;
    let row = 0;
    for (let y = -sy * 0.2; y <= ph + sy * 0.5; y += sy) {
      const xOffset = row % 2 === 1 ? sx / 2 : 0;
      for (let x = -sx * 0.2 + xOffset; x <= pw + sx * 0.5; x += sx) {
        centers.push([x, y]);
      }
      row += 1;
    }
  }

  for (const [cx, cy] of centers) {
    const el = document.createElement("div");
    el.className = "wm-item";
    el.textContent = state.watermark.text;
    el.style.left = `${cx * scale}px`;
    el.style.top = `${cy * scale}px`;
    el.style.fontSize = `${state.watermark.font_size * scale}px`;
    el.style.color = state.watermark.color;
    el.style.opacity = String(state.watermark.opacity);
    el.style.transform = `translate(-50%, -50%) rotate(${state.watermark.angle_deg}deg)`;
    els.watermarkOverlay.appendChild(el);
  }
}

function addStampAt(seal, xPt, yPt) {
  if (!seal || !state.pdfDoc) return null;
  const id = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  state.stamps.push({
    id,
    seal_id: seal.id,
    page: state.currentPage,
    x_pt: Math.round(xPt * 100) / 100,
    y_pt: Math.round(yPt * 100) / 100,
    diameter_mm: seal.default_diameter_mm || 42,
    opacity: 0.9,
    rotation_deg: 0,
    company_name: seal.company_name || null,
  });
  state.selectedStampId = id;
  renderStampOverlay();
  renderSelectedStampPanel();
  updateControlEnablement();
  return id;
}

function renderStampOverlay() {
  els.stampOverlay.innerHTML = "";
  els.placedCount.textContent = String(state.stamps.length);
  const scale = pxPerPt();
  const pageStamps = state.stamps.filter((s) => s.page === state.currentPage);

  for (const stamp of pageStamps) {
    const seal = getSeal(stamp.seal_id);
    if (!seal) continue;
    const ratio = seal.image_width && seal.image_height ? seal.image_height / seal.image_width : 1;
    const widthPx = stamp.diameter_mm * MM_TO_PT * scale;
    const heightPx = widthPx * ratio;

    const el = document.createElement("div");
    el.className = `placed-stamp${stamp.id === state.selectedStampId ? " selected" : ""}`;
    el.style.left = `${stamp.x_pt * scale}px`;
    el.style.top = `${stamp.y_pt * scale}px`;
    el.style.width = `${widthPx}px`;
    el.style.height = `${heightPx}px`;
    el.style.opacity = String(stamp.opacity);
    el.style.transform = `translate(-50%, -50%) rotate(${stamp.rotation_deg}deg)`;
    el.innerHTML = `
      <img src="${getSealUrl(seal.id)}" alt="${escapeHtml(seal.name)}" draggable="false" />
      <button type="button" class="stamp-delete-btn" title="删除">×</button>
      <div class="stamp-resize-handle" title="拖拽缩放大小"></div>
    `;

    const delBtn = el.querySelector(".stamp-delete-btn");
    delBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.stamps = state.stamps.filter((s) => s.id !== stamp.id);
      if (state.selectedStampId === stamp.id) state.selectedStampId = null;
      renderStampOverlay();
      renderSelectedStampPanel();
      updateControlEnablement();
    });

    const resizeHandle = el.querySelector(".stamp-resize-handle");
    resizeHandle.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      const stageRect = els.pageStage.getBoundingClientRect();
      const centerXClient = stageRect.left + stamp.x_pt * scale;
      const centerYClient = stageRect.top + stamp.y_pt * scale;

      const onResizeMove = (me) => {
        const halfW = Math.max(12, Math.abs(me.clientX - centerXClient));
        const halfH = Math.max(12, Math.abs(me.clientY - centerYClient));
        const newWidthPx = Math.max(halfW * 2, (halfH * 2) / Math.max(0.15, ratio));
        const newDiameterMm = Math.round(Math.max(8, Math.min(120, newWidthPx / (MM_TO_PT * scale))) * 10) / 10;
        stamp.diameter_mm = newDiameterMm;
        el.style.width = `${newDiameterMm * MM_TO_PT * scale}px`;
        el.style.height = `${newDiameterMm * MM_TO_PT * scale * ratio}px`;
        const diaInput = document.getElementById("selStampDia");
        if (diaInput) diaInput.value = String(newDiameterMm);
      };
      const onResizeUp = () => {
        window.removeEventListener("mousemove", onResizeMove);
        window.removeEventListener("mouseup", onResizeUp);
        renderSelectedStampPanel();
      };
      window.addEventListener("mousemove", onResizeMove);
      window.addEventListener("mouseup", onResizeUp);
    });

    el.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      state.selectedStampId = stamp.id;
      renderStampOverlay();
      renderSelectedStampPanel();

      const startX = e.clientX;
      const startY = e.clientY;
      const origXPt = stamp.x_pt;
      const origYPt = stamp.y_pt;

      const onMove = (me) => {
        const dx = (me.clientX - startX) / scale;
        const dy = (me.clientY - startY) / scale;
        stamp.x_pt = Math.round((origXPt + dx) * 100) / 100;
        stamp.y_pt = Math.round((origYPt + dy) * 100) / 100;
        el.style.left = `${stamp.x_pt * scale}px`;
        el.style.top = `${stamp.y_pt * scale}px`;
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        renderSelectedStampPanel();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    els.stampOverlay.appendChild(el);
  }
}

function renderSelectedStampPanel() {
  const stamp = state.stamps.find((s) => s.id === state.selectedStampId);
  if (!stamp) {
    els.selectedStampPanel.innerHTML =
      '<div class="muted-empty">在画布上点击已有印章可调节大小、透明度和角度，或直接拖拽移动位置。</div>';
    return;
  }

  const sealOptions = state.seals
    .map(
      (s) =>
        `<option value="${s.id}" ${s.id === stamp.seal_id ? "selected" : ""}>${escapeHtml(s.name)}</option>`
    )
    .join("");

  els.selectedStampPanel.innerHTML = `
    <div class="field-group">
      <label class="field-label">当前页码：第 ${stamp.page} 页 · 坐标 (${(stamp.x_pt / MM_TO_PT).toFixed(1)}mm, ${(stamp.y_pt / MM_TO_PT).toFixed(1)}mm)</label>
      <select id="selStampSeal" class="input">${sealOptions}</select>
    </div>
    <div class="inline-row">
      <div class="field-group flex-1">
        <label class="field-label">直径/宽度 (mm)</label>
        <input id="selStampDia" type="number" class="input" value="${stamp.diameter_mm}" min="8" max="120" step="1" />
      </div>
      <div class="field-group flex-1">
        <label class="field-label">旋转角度 (°)</label>
        <input id="selStampRot" type="number" class="input" value="${stamp.rotation_deg}" min="-180" max="180" step="1" />
      </div>
    </div>
    <div class="field-group">
      <label class="field-label">不透明度：<span id="selStampOpVal">${Math.round(stamp.opacity * 100)}%</span></label>
      <input id="selStampOp" type="range" min="20" max="100" value="${Math.round(stamp.opacity * 100)}" />
    </div>
    <div class="inline-row">
      <button id="btnCopyAllPages" class="btn btn-xs btn-secondary flex-1">复制到所有页</button>
      <button id="btnDeleteSelectedStamp" class="btn btn-xs btn-primary">删除此章</button>
    </div>
  `;

  document.getElementById("selStampSeal").addEventListener("change", (e) => {
    stamp.seal_id = e.target.value;
    renderStampOverlay();
  });
  document.getElementById("selStampDia").addEventListener("input", (e) => {
    stamp.diameter_mm = Math.max(8, Math.min(120, Number(e.target.value) || 42));
    renderStampOverlay();
  });
  document.getElementById("selStampRot").addEventListener("input", (e) => {
    stamp.rotation_deg = Number(e.target.value) || 0;
    renderStampOverlay();
  });
  document.getElementById("selStampOp").addEventListener("input", (e) => {
    const val = Number(e.target.value) || 90;
    stamp.opacity = val / 100;
    document.getElementById("selStampOpVal").textContent = `${val}%`;
    renderStampOverlay();
  });
  document.getElementById("btnCopyAllPages").addEventListener("click", () => {
    if (!state.detection) return;
    let added = 0;
    for (let p = 1; p <= state.detection.page_count; p += 1) {
      if (p === stamp.page) continue;
      state.stamps.push({
        ...stamp,
        id: `st_${Date.now()}_${p}_${Math.random().toString(36).slice(2, 5)}`,
        page: p,
      });
      added += 1;
    }
    renderStampOverlay();
    updateControlEnablement();
    showToast(`已复制到其余 ${added} 页`);
  });
  document.getElementById("btnDeleteSelectedStamp").addEventListener("click", () => {
    state.stamps = state.stamps.filter((s) => s.id !== stamp.id);
    state.selectedStampId = null;
    renderStampOverlay();
    renderSelectedStampPanel();
    updateControlEnablement();
  });
}

// --- Client-Side PDF Export (pdf-lib) ---
function viewportPtToPdfLib(page, xPt, yPt) {
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const box = page.getCropBox();
  if (rot === 90) {
    return { pdfX: box.x + yPt, pdfY: box.y + xPt, rot };
  }
  if (rot === 180) {
    return { pdfX: box.x + box.width - xPt, pdfY: box.y + yPt, rot };
  }
  if (rot === 270) {
    return { pdfX: box.x + box.width - yPt, pdfY: box.y + box.height - xPt, rot };
  }
  return { pdfX: box.x + xPt, pdfY: box.y + box.height - yPt, rot };
}

async function createWatermarkPngBytes(widthPt, heightPt, wm) {
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(widthPt * scale));
  canvas.height = Math.max(1, Math.round(heightPt * scale));
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  ctx.globalAlpha = Math.max(0.02, Math.min(1, wm.opacity));
  ctx.fillStyle = wm.color || "#64748B";
  ctx.font = `500 ${wm.font_size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const centers = [];
  if (wm.mode === "center") {
    centers.push([widthPt / 2, heightPt / 2]);
  } else {
    const sx = Math.max(80, wm.spacing_x);
    const sy = Math.max(60, wm.spacing_y);
    let row = 0;
    for (let y = -sy * 0.2; y <= heightPt + sy * 0.5; y += sy) {
      const xOffset = row % 2 === 1 ? sx / 2 : 0;
      for (let x = -sx * 0.2 + xOffset; x <= widthPt + sx * 0.5; x += sx) {
        centers.push([x, y]);
      }
      row += 1;
    }
  }

  const rad = (wm.angle_deg * Math.PI) / 180;
  for (const [cx, cy] of centers) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.fillText(wm.text.trim(), 0, 0);
    ctx.restore();
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

async function buildSignedPdfBytes(targetPageOnly = null) {
  const { PDFDocument, degrees } = window.PDFLib;
  const pdfDoc = await PDFDocument.load(state.pdfBytes);
  const pages = pdfDoc.getPages();
  const pageCount = pages.length;

  // Cache embedded PNGs per seal_id
  const embeddedSeals = new Map();
  const ensureEmbeddedSeal = async (sealId) => {
    if (embeddedSeals.has(sealId)) return embeddedSeals.get(sealId);
    const pngBytes = await getSealPngBytes(sealId);
    const embedded = await pdfDoc.embedPng(pngBytes);
    embeddedSeals.set(sealId, embedded);
    return embedded;
  };

  // 1. Watermark
  if (state.watermark.enabled && state.watermark.text.trim()) {
    const wmPages = parsePageSpecList(state.watermark.pages, pageCount).filter(
      (p) => targetPageOnly === null || p === targetPageOnly
    );
    const wmCache = new Map();
    for (const pNum of wmPages) {
      const page = pages[pNum - 1];
      const meta = state.detection.pages[pNum - 1];
      const key = `${meta.width_pt}x${meta.height_pt}`;
      let wmImg = wmCache.get(key);
      if (!wmImg) {
        const wmBytes = await createWatermarkPngBytes(meta.width_pt, meta.height_pt, state.watermark);
        wmImg = await pdfDoc.embedPng(wmBytes);
        wmCache.set(key, wmImg);
      }
      const rot = ((page.getRotation().angle % 360) + 360) % 360;
      const box = page.getCropBox();
      const { pdfX, pdfY } = viewportPtToPdfLib(page, 0, meta.height_pt);
      page.drawImage(wmImg, {
        x: pdfX,
        y: pdfY,
        width: meta.width_pt,
        height: meta.height_pt,
        rotate: degrees(-rot),
      });
    }
  }

  // 2. Straddle stamp (骑缝章)
  if (state.straddle.enabled && state.straddle.seal_id) {
    const straddlePages = parsePageSpecList(state.straddle.pages, pageCount);
    if (straddlePages.length >= 2) {
      const sealImg = await getSealHtmlImage(state.straddle.seal_id);
      const totalWpt = state.straddle.diameter_mm * MM_TO_PT;
      const totalHpt = totalWpt * (sealImg.height / Math.max(1, sealImg.width));
      const n = straddlePages.length;
      const stripWpt = totalWpt / n;

      for (let i = 0; i < n; i += 1) {
        const pNum = straddlePages[i];
        if (targetPageOnly !== null && pNum !== targetPageOnly) continue;
        const sx0 = Math.round((i * sealImg.width) / n);
        const sx1 = Math.max(sx0 + 1, Math.round(((i + 1) * sealImg.width) / n));
        const sw = sx1 - sx0;
        const stripCanvas = document.createElement("canvas");
        stripCanvas.width = sw;
        stripCanvas.height = sealImg.height;
        const sctx = stripCanvas.getContext("2d");
        sctx.drawImage(sealImg, sx0, 0, sw, sealImg.height, 0, 0, sw, sealImg.height);
        const stripBlob = await new Promise((resolve) => stripCanvas.toBlob(resolve, "image/png"));
        const stripImg = await pdfDoc.embedPng(new Uint8Array(await stripBlob.arrayBuffer()));

        const page = pages[pNum - 1];
        const meta = state.detection.pages[pNum - 1];
        const cyTop = Math.max(totalHpt / 2, Math.min(meta.height_pt - totalHpt / 2, state.straddle.y_ratio * meta.height_pt));
        const cxTop = state.straddle.edge === "left" ? stripWpt / 2 : meta.width_pt - stripWpt / 2;
        const { pdfX, pdfY, rot } = viewportPtToPdfLib(page, cxTop, cyTop);
        const rad = (-rot * Math.PI) / 180;
        const dx = (stripWpt / 2) * Math.cos(rad) - (totalHpt / 2) * Math.sin(rad);
        const dy = (stripWpt / 2) * Math.sin(rad) + (totalHpt / 2) * Math.cos(rad);
        page.drawImage(stripImg, {
          x: pdfX - dx,
          y: pdfY - dy,
          width: stripWpt,
          height: totalHpt,
          opacity: state.straddle.opacity,
          rotate: degrees(-rot),
        });
      }
    }
  }

  // 3. Placed stamps
  const stampsToApply = targetPageOnly === null ? state.stamps : state.stamps.filter((s) => s.page === targetPageOnly);
  for (const stamp of stampsToApply) {
    if (stamp.page < 1 || stamp.page > pageCount) continue;
    const embedded = await ensureEmbeddedSeal(stamp.seal_id);
    const page = pages[stamp.page - 1];
    const wPt = stamp.diameter_mm * MM_TO_PT;
    const hPt = wPt * (embedded.height / Math.max(1, embedded.width));

    const { pdfX, pdfY, rot } = viewportPtToPdfLib(page, stamp.x_pt, stamp.y_pt);
    const ccwDeg = -stamp.rotation_deg - rot;
    const rad = (ccwDeg * Math.PI) / 180;
    const dx = (wPt / 2) * Math.cos(rad) - (hPt / 2) * Math.sin(rad);
    const dy = (wPt / 2) * Math.sin(rad) + (hPt / 2) * Math.cos(rad);

    page.drawImage(embedded, {
      x: pdfX - dx,
      y: pdfY - dy,
      width: wPt,
      height: hPt,
      opacity: Math.max(0.05, Math.min(1, stamp.opacity)),
      rotate: degrees(ccwDeg),
    });
  }

  return await pdfDoc.save();
}

// --- Seal Add / Edit / Delete Modals ---
function openAddSealModal() {
  els.sealModalTitle.textContent = "上传印章 / 签名";
  els.editSealId.value = "";
  els.sealFileGroup.classList.remove("hidden");
  els.cleanBgGroup.classList.remove("hidden");
  els.sealFileInput.required = true;
  els.sealForm.reset();
  els.sealDiameterInput.value = "42";
  els.sealCleanBgInput.checked = true;
  els.sealModal.classList.remove("hidden");
}

function openEditSealModal(seal) {
  els.sealModalTitle.textContent = "编辑印章信息";
  els.editSealId.value = seal.id;
  els.sealFileGroup.classList.add("hidden");
  els.cleanBgGroup.classList.add("hidden");
  els.sealFileInput.required = false;
  els.sealNameInput.value = seal.name;
  els.sealCompanyInput.value = seal.company_name || "";
  els.sealAliasesInput.value = (seal.aliases || []).join(", ");
  els.sealDiameterInput.value = String(seal.default_diameter_mm || 42);
  els.sealModal.classList.remove("hidden");
}

async function deleteSeal(sealId) {
  await idbDeleteSeal(sealId);
  localStorage.setItem(SEED_FLAG_KEY, "1");
  const oldUrl = state.sealUrlCache.get(sealId);
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  state.sealUrlCache.delete(sealId);
  state.sealBytesCache.delete(sealId);
  state.sealImageCache.delete(sealId);
  await fetchSeals();
  showToast("印章已删除");
}

// --- Event Bindings ---
els.pdfFileInput.addEventListener("change", (e) => uploadPdfFile(e.target.files[0]));

els.canvasViewport.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (!state.draggingSealId) {
    els.emptyDropzone.classList.add("dragover");
  }
});
els.canvasViewport.addEventListener("dragleave", () => {
  els.emptyDropzone.classList.remove("dragover");
});
els.canvasViewport.addEventListener("drop", (e) => {
  e.preventDefault();
  els.emptyDropzone.classList.remove("dragover");
  if (state.draggingSealId) return;
  const file = e.dataTransfer?.files?.[0];
  if (file && file.name.toLowerCase().endsWith(".pdf")) {
    uploadPdfFile(file);
  }
});

els.pageStage.addEventListener("dragover", (e) => {
  const sealId = state.draggingSealId || e.dataTransfer?.getData("application/x-seal-id");
  if (!sealId || !state.pdfDoc) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  const seal = getSeal(sealId);
  if (!seal) return;

  const rect = els.pageStage.getBoundingClientRect();
  const scale = pxPerPt();
  const ratio = seal.image_width && seal.image_height ? seal.image_height / seal.image_width : 1;
  const wPx = (seal.default_diameter_mm || 42) * MM_TO_PT * scale;
  const hPx = wPx * ratio;
  const leftPx = e.clientX - rect.left;
  const topPx = e.clientY - rect.top;

  if (els.dragGhost.dataset.sealId !== seal.id) {
    els.dragGhost.dataset.sealId = seal.id;
    els.dragGhost.innerHTML = `<img src="${getSealUrl(seal.id)}" alt="" />`;
  }
  els.dragGhost.style.left = `${leftPx}px`;
  els.dragGhost.style.top = `${topPx}px`;
  els.dragGhost.style.width = `${wPx}px`;
  els.dragGhost.style.height = `${hPx}px`;
  els.dragGhost.classList.remove("hidden");
});

els.pageStage.addEventListener("dragleave", (e) => {
  if (!els.pageStage.contains(e.relatedTarget)) {
    els.dragGhost.classList.add("hidden");
  }
});

els.pageStage.addEventListener("drop", (e) => {
  const sealId = state.draggingSealId || e.dataTransfer?.getData("application/x-seal-id");
  if (!sealId || !state.pdfDoc) return;
  e.preventDefault();
  e.stopPropagation();
  els.dragGhost.classList.add("hidden");
  state.draggingSealId = null;

  const seal = getSeal(sealId);
  if (!seal) return;
  const rect = els.pageStage.getBoundingClientRect();
  const scale = pxPerPt();
  const xPt = (e.clientX - rect.left) / scale;
  const yPt = (e.clientY - rect.top) / scale;
  addStampAt(seal, xPt, yPt);
});

els.btnPrevPage.addEventListener("click", async () => {
  if (state.currentPage > 1) {
    state.currentPage -= 1;
    await renderCurrentPage();
  }
});

els.btnNextPage.addEventListener("click", async () => {
  if (state.detection && state.currentPage < state.detection.page_count) {
    state.currentPage += 1;
    await renderCurrentPage();
  }
});

els.chkShowCandidates.addEventListener("change", (e) => {
  state.showCandidates = e.target.checked;
  renderCandidateOverlay();
});

els.chkClickToStamp.addEventListener("change", (e) => {
  state.clickToStamp = e.target.checked;
  els.pageStage.classList.toggle("click-stamp-mode", state.clickToStamp);
  renderCandidateOverlay();
});

els.zoomSelect.addEventListener("change", (e) => {
  state.zoom = Number(e.target.value) || 1;
  renderCurrentPage();
});

els.pageStage.addEventListener("click", (e) => {
  if (!state.clickToStamp || !state.pdfDoc) return;
  const seal = getSeal(state.activeSealId);
  if (!seal) {
    showToast("请先选择一个印章");
    return;
  }
  const rect = els.pageStage.getBoundingClientRect();
  const scale = pxPerPt();
  const xPt = (e.clientX - rect.left) / scale;
  const yPt = (e.clientY - rect.top) / scale;
  addStampAt(seal, xPt, yPt);
});

els.btnRedetectCompany.addEventListener("click", async () => {
  const det = await runDetection();
  if (det) showToast(`重新查找完成，共 ${det.candidates.length} 个候选位置`);
});
els.btnRedetectAll.addEventListener("click", async () => {
  const det = await runDetection();
  if (det) showToast(`扫描完成，共 ${det.candidates.length} 个候选位置`);
});
els.btnStampSpecifiedCompany.addEventListener("click", stampForSpecifiedCompany);
els.btnAutoPlaceAll.addEventListener("click", autoPlaceAllMatched);
els.btnClearStamps.addEventListener("click", () => {
  state.stamps = [];
  state.selectedStampId = null;
  renderStampOverlay();
  renderSelectedStampPanel();
  updateControlEnablement();
});

// Straddle bindings
els.straddleEnabled.addEventListener("change", (e) => {
  state.straddle.enabled = e.target.checked;
});
els.straddleSealSelect.addEventListener("change", (e) => {
  state.straddle.seal_id = e.target.value;
});
els.straddleEdge.addEventListener("change", (e) => {
  state.straddle.edge = e.target.value;
});
els.straddleDiameter.addEventListener("input", (e) => {
  state.straddle.diameter_mm = Number(e.target.value) || 42;
});
els.straddleYRatio.addEventListener("input", (e) => {
  const val = Number(e.target.value) || 55;
  state.straddle.y_ratio = val / 100;
  els.straddleYVal.textContent = `${val}%`;
});

// Watermark bindings
els.wmEnabled.addEventListener("change", (e) => {
  state.watermark.enabled = e.target.checked;
  renderWatermarkOverlay();
});
els.wmText.addEventListener("input", (e) => {
  state.watermark.text = e.target.value;
  renderWatermarkOverlay();
});
els.wmMode.addEventListener("change", (e) => {
  state.watermark.mode = e.target.value;
  renderWatermarkOverlay();
});
els.wmPages.addEventListener("input", (e) => {
  state.watermark.pages = e.target.value;
  renderWatermarkOverlay();
});
els.wmFontSize.addEventListener("input", (e) => {
  state.watermark.font_size = Number(e.target.value) || 28;
  renderWatermarkOverlay();
});
els.wmColor.addEventListener("input", (e) => {
  state.watermark.color = e.target.value;
  renderWatermarkOverlay();
});
els.wmAngle.addEventListener("input", (e) => {
  const val = Number(e.target.value) || 0;
  state.watermark.angle_deg = val;
  els.wmAngleVal.textContent = `${val}°`;
  renderWatermarkOverlay();
});
els.wmOpacity.addEventListener("input", (e) => {
  const val = Number(e.target.value) || 14;
  state.watermark.opacity = val / 100;
  els.wmOpacityVal.textContent = `${val}%`;
  renderWatermarkOverlay();
});
document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    els.wmText.value = btn.dataset.wm;
    state.watermark.text = btn.dataset.wm;
    if (!state.watermark.enabled) {
      state.watermark.enabled = true;
      els.wmEnabled.checked = true;
    }
    renderWatermarkOverlay();
  });
});

// Seal modal
els.btnOpenAddSeal.addEventListener("click", openAddSealModal);
els.btnCloseSealModal.addEventListener("click", () => els.sealModal.classList.add("hidden"));
els.sealForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = els.editSealId.value;
  if (editId) {
    const existing = state.seals.find((s) => s.id === editId);
    if (!existing) return;
    const aliases = els.sealAliasesInput.value
      .replaceAll("，", ",")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const updated = {
      ...existing,
      name: els.sealNameInput.value.trim() || existing.name,
      company_name: els.sealCompanyInput.value.trim(),
      aliases,
      default_diameter_mm: Number(els.sealDiameterInput.value) || 42,
    };
    await idbPutSeal(updated);
    els.sealModal.classList.add("hidden");
    await fetchSeals();
    if (state.pdfDoc) await runDetection();
    showToast("印章信息已更新");
    return;
  }

  const file = els.sealFileInput.files[0];
  if (!file) return;
  showToast("正在本地抠图并保存...");
  try {
    const processedBlob = await preprocessSealUpload(file, els.sealCleanBgInput.checked);
    const bytes = new Uint8Array(await processedBlob.arrayBuffer());
    const bmp = await createImageBitmap(processedBlob);
    const id = `seal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const aliases = els.sealAliasesInput.value
      .replaceAll("，", ",")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const record = {
      id,
      name: els.sealNameInput.value.trim() || file.name.replace(/\.[^.]+$/, ""),
      company_name: els.sealCompanyInput.value.trim(),
      aliases,
      default_diameter_mm: Number(els.sealDiameterInput.value) || 42,
      image_width: bmp.width,
      image_height: bmp.height,
      png_bytes: bytes,
    };
    bmp.close();
    await idbPutSeal(record);
    localStorage.setItem(SEED_FLAG_KEY, "1");
    state.activeSealId = record.id;
    els.sealModal.classList.add("hidden");
    await fetchSeals();
    showToast(`已保存到本机浏览器：${record.name}`);
    if (state.pdfDoc) {
      runDetection().catch((err) => console.warn(err));
    }
  } catch (err) {
    console.error(err);
    showToast(`处理印章失败: ${err.message || err}`);
  }
});

// Local Export Preview & Export
els.btnServerPreview.addEventListener("click", async () => {
  if (!state.pdfDoc) return;
  try {
    showToast("正在生成本地效果预览...");
    const outBytes = await buildSignedPdfBytes(state.currentPage);
    const previewDoc = await window.pdfjsLib.getDocument({ data: outBytes }).promise;
    const page = await previewDoc.getPage(state.currentPage);
    const viewport = page.getViewport({ scale: 1.8 });
    els.serverPreviewCanvas.width = Math.round(viewport.width);
    els.serverPreviewCanvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: els.serverPreviewCanvas.getContext("2d"), viewport }).promise;
    els.previewModal.classList.remove("hidden");
  } catch (err) {
    console.error(err);
    showToast(`预览失败: ${err.message || err}`);
  }
});
els.btnClosePreviewModal.addEventListener("click", () => els.previewModal.classList.add("hidden"));

els.btnExportPdf.addEventListener("click", async () => {
  if (!state.pdfDoc) return;
  try {
    showToast("正在本地合成并导出 PDF...");
    const outBytes = await buildSignedPdfBytes(null);
    const blob = new Blob([outBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = els.exportFilename.value.trim() || "document_signed.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("导出成功！");
  } catch (err) {
    console.error(err);
    showToast(`导出失败: ${err.message || err}`);
  }
});

// --- Auth Gate ---
function showLoginGate(errorMsg = "") {
  els.loginOverlay.classList.remove("hidden");
  if (errorMsg) {
    els.loginError.textContent = errorMsg;
    els.loginError.classList.remove("hidden");
  } else {
    els.loginError.classList.add("hidden");
  }
  setTimeout(() => els.loginPasswordInput.focus(), 50);
}

function hideLoginGate() {
  els.loginOverlay.classList.add("hidden");
  els.loginError.classList.add("hidden");
  els.loginPasswordInput.value = "";
}

els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = els.loginPasswordInput.value;
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showLoginGate(err.detail || "访问密码错误");
    return;
  }
  hideLoginGate();
  els.btnLogout.classList.remove("hidden");
  await fetchSeals();
});

els.btnLogout.addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" });
  state.seals = [];
  state.sealBytesCache.clear();
  state.sealImageCache.clear();
  state.docId = null;
  state.pdfDoc = null;
  state.pdfBytes = null;
  state.stamps = [];
  renderSeals();
  showLoginGate();
});

async function bootstrap() {
  try {
    const res = await fetch("/api/auth/status");
    if (res.ok) {
      const auth = await res.json();
      if (auth.auth_enabled) {
        els.btnLogout.classList.toggle("hidden", !auth.authenticated);
        if (!auth.authenticated) {
          showLoginGate();
          return;
        }
      }
    }
  } catch (_) {
    // Pure static CDN hosting without backend auth endpoint
  }
  await fetchSeals();
}

bootstrap();
