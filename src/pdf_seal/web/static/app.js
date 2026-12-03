const MM_TO_PT = 72 / 25.4;
const BASE_PX_PER_PT = 1.22;

const state = {
  seals: [],
  activeSealId: null,
  docId: null,
  filename: "",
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
  pageImage: document.getElementById("pageImage"),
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
  serverPreviewImg: document.getElementById("serverPreviewImg"),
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

async function fetchSeals() {
  const res = await fetch("/api/seals");
  if (res.status === 401) {
    showLoginGate("登录已失效，请重新输入访问密码");
    return;
  }
  state.seals = await res.json();
  if (!state.activeSealId || !state.seals.some((s) => s.id === state.activeSealId)) {
    state.activeSealId = state.seals[0]?.id || null;
  }
  if (!state.straddle.seal_id && state.seals[0]) {
    state.straddle.seal_id = state.seals[0].id;
  }
  renderSeals();
  renderSealSelects();
}

function renderSeals() {
  els.sealList.innerHTML = "";
  if (state.seals.length === 0) {
    els.sealList.innerHTML = '<div class="muted-empty">暂无印章，请点击右上角上传</div>';
    return;
  }
  for (const seal of state.seals) {
    const card = document.createElement("div");
    card.className = `seal-card${seal.id === state.activeSealId ? " active" : ""}`;
    card.draggable = true;
    card.title = "按住拖拽到右侧 PDF 页面，或双击放到页面中央";
    card.innerHTML = `
      <img class="seal-thumb" src="/api/seals/${seal.id}/image" alt="${seal.name}" draggable="false" />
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
      if (!meta || !state.docId) return;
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
    .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}${s.company_name ? " - " + escapeHtml(s.company_name) : ""}</option>`)
    .join("");
  els.specifiedSealSelect.innerHTML = optionsHtml;
  els.straddleSealSelect.innerHTML = optionsHtml;
  if (state.activeSealId) els.specifiedSealSelect.value = state.activeSealId;
  if (state.straddle.seal_id) els.straddleSealSelect.value = state.straddle.seal_id;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function matchSealByCompanyName(companyName) {
  const clean = (companyName || "").replace(/\s+/g, "");
  if (!clean) return getSeal(state.activeSealId);
  for (const s of state.seals) {
    const terms = [s.company_name, ...(s.aliases || []), s.name].filter(Boolean);
    for (const t of terms) {
      const tc = t.replace(/\s+/g, "");
      if (tc && (tc === clean || tc.includes(clean) || clean.includes(tc))) {
        return s;
      }
    }
  }
  return null;
}

async function uploadPdfFile(file) {
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  showToast("正在解析并识别 PDF 公司与签章位置...");
  const res = await fetch("/api/pdfs/upload", { method: "POST", body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.detail || "PDF 上传失败");
    return;
  }
  const data = await res.json();
  state.docId = data.doc_id;
  state.filename = data.filename;
  state.detection = data.detection;
  state.currentPage = 1;
  state.stamps = [];
  state.selectedStampId = null;

  const stem = data.filename.replace(/\.pdf$/i, "");
  els.exportFilename.value = `${stem}_signed.pdf`;

  // Auto-populate specified company input with first detected company
  if (data.detection.detected_companies.length > 0) {
    const firstCompany = data.detection.detected_companies[0];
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
  showToast(`已加载 ${data.filename}，识别到 ${data.detection.candidates.length} 个候选位置`);
}

function updateControlEnablement() {
  const hasDoc = Boolean(state.docId);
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
  if (!state.docId) return;
  const typedCompany = els.specifiedCompanyInput.value.trim();
  const targetCompanies = [...new Set([typedCompany, ...extraCompanies].filter(Boolean))];
  const keywords = els.customKeywordInput.value
    .replaceAll("，", ",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const res = await fetch(`/api/pdfs/${state.docId}/detect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target_companies: targetCompanies,
      keywords,
      include_default_anchors: true,
    }),
  });
  if (!res.ok) {
    showToast("位置识别失败");
    return null;
  }
  state.detection = await res.json();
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
    (c) => c.matched_text.replace(/\s+/g, "").includes(compactTarget) || compactTarget.includes(c.matched_text.replace(/\s+/g, ""))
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
    showToast("未自动匹配到已绑定的印章，请指定公司名称或手动点击盖章");
    return;
  }
  const align = els.placementAlignSelect.value || "center";
  // Prefer company matches over anchor matches at the same spot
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
  if (!meta) return;
  els.emptyDropzone.classList.add("hidden");
  els.pageStage.classList.remove("hidden");

  const scale = pxPerPt();
  els.pageStage.style.width = `${meta.width_pt * scale}px`;
  els.pageStage.style.height = `${meta.height_pt * scale}px`;
  els.pageIndicator.textContent = `第 ${state.currentPage} / ${state.detection.page_count} 页`;
  els.pageImage.src = `/api/pdfs/${state.docId}/pages/${state.currentPage}?dpi=144`;

  updateControlEnablement();
  renderCandidateOverlay();
  renderWatermarkOverlay();
  renderStampOverlay();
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

function pageMatchesSpec(pageNum, spec, pageCount) {
  const clean = (spec || "all").trim().toLowerCase();
  if (!clean || clean === "all" || clean === "*") return true;
  if (clean === "first") return pageNum === 1;
  if (clean === "last") return pageNum === pageCount;
  for (const part of clean.split(",")) {
    const p = part.trim();
    if (!p) continue;
    if (p.includes("-")) {
      const [a, b] = p.split("-").map((n) => parseInt(n.trim(), 10));
      if (!Number.isNaN(a) && !Number.isNaN(b) && pageNum >= Math.min(a, b) && pageNum <= Math.max(a, b)) return true;
    } else if (parseInt(p, 10) === pageNum) {
      return true;
    }
  }
  return false;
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
  if (!seal || !state.docId) return null;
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
      <img src="/api/seals/${seal.id}/image" alt="${escapeHtml(seal.name)}" draggable="false" />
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

function openAddSealModal() {
  els.sealModalTitle.textContent = "上传新印章";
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
  els.sealModalTitle.textContent = "编辑印章公司名称";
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
  const res = await fetch(`/api/seals/${sealId}`, { method: "DELETE" });
  if (res.ok) {
    await fetchSeals();
    showToast("印章已删除");
  }
}

function buildExportPayload() {
  return {
    stamps: state.stamps,
    watermark: state.watermark,
    straddle: state.straddle,
    output_filename: els.exportFilename.value.trim() || null,
  };
}

// Event bindings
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
  if (!sealId || !state.docId) return;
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
    els.dragGhost.innerHTML = `<img src="/api/seals/${seal.id}/image" alt="" />`;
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
  if (!sealId || !state.docId) return;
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
  if (!state.clickToStamp || !state.docId) return;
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
    const aliases = els.sealAliasesInput.value
      .replaceAll("，", ",")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch(`/api/seals/${editId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: els.sealNameInput.value.trim(),
        company_name: els.sealCompanyInput.value.trim(),
        aliases,
        default_diameter_mm: Number(els.sealDiameterInput.value) || 42,
      }),
    });
    if (res.ok) {
      els.sealModal.classList.add("hidden");
      await fetchSeals();
      if (state.docId) await runDetection();
      showToast("印章信息已更新");
    }
    return;
  }

  const file = els.sealFileInput.files[0];
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  form.append("name", els.sealNameInput.value.trim());
  form.append("company_name", els.sealCompanyInput.value.trim());
  form.append("aliases", els.sealAliasesInput.value.trim());
  form.append("default_diameter_mm", els.sealDiameterInput.value || "42");
  form.append("clean_background", String(els.sealCleanBgInput.checked));

  const res = await fetch("/api/seals", { method: "POST", body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.detail || "上传印章失败");
    return;
  }
  const created = await res.json();
  state.activeSealId = created.id;
  els.sealModal.classList.add("hidden");
  await fetchSeals();
  if (state.docId) await runDetection();
  showToast(`已添加印章：${created.name}`);
});

// Server preview & export
els.btnServerPreview.addEventListener("click", async () => {
  if (!state.docId) return;
  showToast("正在生成后端渲染效果...");
  const res = await fetch(`/api/pdfs/${state.docId}/preview-page/${state.currentPage}?dpi=144`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildExportPayload()),
  });
  if (!res.ok) {
    showToast("预览生成失败");
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  els.serverPreviewImg.src = url;
  els.previewModal.classList.remove("hidden");
});
els.btnClosePreviewModal.addEventListener("click", () => els.previewModal.classList.add("hidden"));

els.btnExportPdf.addEventListener("click", async () => {
  if (!state.docId) return;
  showToast("正在导出签章 PDF...");
  const res = await fetch(`/api/pdfs/${state.docId}/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildExportPayload()),
  });
  if (!res.ok) {
    showToast("导出失败");
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = els.exportFilename.value.trim() || "document_signed.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast("导出成功！");
});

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
  state.docId = null;
  state.stamps = [];
  renderSeals();
  showLoginGate();
});

async function bootstrap() {
  const res = await fetch("/api/auth/status");
  const auth = await res.json();
  if (auth.auth_enabled) {
    els.btnLogout.classList.toggle("hidden", !auth.authenticated);
    if (!auth.authenticated) {
      showLoginGate();
      return;
    }
  }
  await fetchSeals();
}

bootstrap();
