import { convert } from "./libreoffice.js";
import "./network.js";

const $ = (id) => document.getElementById(id);
const fileInput = $("fileInput");
const dropZone = $("dropZone");
const browseButton = $("browseButton");
const fileList = $("fileList");
const queueSection = $("queueSection");
const queueCount = $("queueCount");
const clearButton = $("clearButton");
const convertButton = $("convertButton");
const convertButtonLabel = $("convertButtonLabel");
const queueHint = $("queueHint");
const statusPanel = $("statusPanel");
const statusIndicator = $("statusIndicator");
const statusText = $("statusText");
const statusDetail = $("statusDetail");
const progressFill = $("progressFill");
const resultsSection = $("resultsSection");
const resultsTitle = $("resultsTitle");
const resultsSummary = $("resultsSummary");
const resultList = $("resultList");
const errorMessage = $("errorMessage");
const compatibilityWarning = $("compatibilityWarning");

let queue = [];
let running = false;
let downloadUrls = [];

const supported = (
  typeof WebAssembly === "object" &&
  typeof WebAssembly.Suspending === "function" &&
  typeof WebAssembly.promising === "function" &&
  "DecompressionStream" in self &&
  "serviceWorker" in navigator &&
  window.isSecureContext
);

if (!supported) {
  compatibilityWarning.hidden = false;
  convertButton.disabled = true;
  queueHint.textContent = "Use a current Chrome or Edge browser on HTTPS.";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function clearError() {
  errorMessage.hidden = true;
  errorMessage.textContent = "";
}

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function revokeDownloads() {
  for (const url of downloadUrls) URL.revokeObjectURL(url);
  downloadUrls = [];
}

function updateQueue() {
  fileList.replaceChildren();
  queueSection.hidden = queue.length === 0;
  queueCount.textContent = `${queue.length} ${queue.length === 1 ? "document" : "documents"} selected`;
  convertButton.disabled = !supported || queue.length === 0 || running;
  fileInput.disabled = running;
  browseButton.disabled = running;
  clearButton.disabled = running;
  dropZone.setAttribute("aria-disabled", String(running));
  convertButtonLabel.textContent = running ? "Converting…" : "Convert to PDF";
  queueHint.textContent = queue.length
    ? "Original documents remain unchanged."
    : "Your documents never leave this device.";

  queue.forEach((file, index) => {
    const row = document.createElement("li");
    row.className = "file-row";

    const type = document.createElement("span");
    type.className = "file-type";
    type.textContent = file.name.toLowerCase().endsWith(".docx") ? "DOCX" : "DOC";

    const info = document.createElement("span");
    info.className = "file-info";
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.name;
    name.title = file.name;
    const size = document.createElement("span");
    size.className = "file-size";
    size.textContent = formatBytes(file.size);
    info.append(name, size);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-file";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${file.name}`);
    remove.disabled = running;
    remove.addEventListener("click", () => {
      queue.splice(index, 1);
      updateQueue();
      clearError();
    });

    row.append(type, info, remove);
    fileList.append(row);
  });
}

function addFiles(fileListLike) {
  if (running) return;
  const picked = Array.from(fileListLike || []);
  if (!picked.length) return;

  const accepted = picked.filter((file) => /\.docx?$/i.test(file.name));
  const rejected = picked.filter((file) => !/\.docx?$/i.test(file.name));

  if (rejected.length) {
    showError(`Unsupported file type: ${rejected.map((file) => file.name).join(", ")}. Choose .doc or .docx files.`);
  } else {
    clearError();
  }

  for (const file of accepted) {
    const duplicate = queue.some((queued) =>
      queued.name === file.name && queued.size === file.size && queued.lastModified === file.lastModified
    );
    if (!duplicate) queue.push(file);
  }

  updateQueue();
}

function safeStem(name) {
  return name
    .replace(/\.docx?$/i, "")
    .replace(/[^A-Za-z0-9._ -]+/g, "_")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 100) || "document";
}

function makeEngineInputs(files) {
  const usedStems = new Map();
  return files.map((file) => {
    const originalStem = file.name.replace(/\.docx?$/i, "") || "document";
    const safe = safeStem(file.name);
    const count = usedStems.get(safe.toLowerCase()) || 0;
    usedStems.set(safe.toLowerCase(), count + 1);
    const suffix = count ? ` (${count + 1})` : "";
    const internalStem = `${safe}${suffix}`;
    const extension = file.name.toLowerCase().endsWith(".docx") ? ".docx" : ".doc";
    return {
      internalName: internalStem + extension,
      expectedOutput: internalStem + ".pdf",
      downloadName: originalStem + suffix + ".pdf",
      file
    };
  });
}

function setStatus(message, detail = "", complete = false, failed = false) {
  statusPanel.hidden = false;
  statusText.textContent = message;
  statusDetail.textContent = detail;
  statusIndicator.classList.toggle("busy", !complete);
  statusIndicator.classList.toggle("failed", failed);
  progressFill.classList.toggle("failed", failed);
  progressFill.classList.toggle("indeterminate", !complete);
  if (complete) progressFill.style.width = "100%";
  else progressFill.style.width = "";
}

function addResultRow(output, downloadName) {
  const row = document.createElement("li");
  row.className = "result-row";

  const type = document.createElement("span");
  type.className = "file-type";
  type.textContent = "PDF";

  const info = document.createElement("span");
  info.className = "file-info";
  const name = document.createElement("span");
  name.className = "file-name";
  name.textContent = downloadName;
  name.title = downloadName;
  const size = document.createElement("span");
  size.className = "file-size";
  size.textContent = formatBytes(output.bytes.byteLength);
  info.append(name, size);

  const blob = new Blob([output.bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  downloadUrls.push(url);

  const link = document.createElement("a");
  link.className = "download-link";
  link.href = url;
  link.download = downloadName;
  link.textContent = "Download";
  link.setAttribute("aria-label", `Download ${downloadName}`);

  row.append(type, info, link);
  resultList.append(row);
}

async function registerLocalWorker() {
  const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  await navigator.serviceWorker.ready;

  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        navigator.serviceWorker.removeEventListener("controllerchange", changed);
        reject(new Error("The local asset worker did not take control of this page. Refresh and try again."));
      }, 8000);
      function changed() {
        clearTimeout(timeout);
        resolve();
      }
      navigator.serviceWorker.addEventListener("controllerchange", changed, { once: true });
    });
  }
  return registration;
}

async function runConversion() {
  if (running || !queue.length || !supported) return;

  running = true;
  clearError();
  revokeDownloads();
  resultsSection.hidden = true;
  resultList.replaceChildren();
  updateQueue();
  setStatus("Preparing local conversion engine…", "First use downloads the engine once");

  try {
    await registerLocalWorker();

    const entries = makeEngineInputs(queue);
    setStatus("Reading documents on this device…", `${entries.length} file${entries.length === 1 ? "" : "s"}`);
    const inputs = await Promise.all(entries.map(async (entry) => ({
      name: entry.internalName,
      bytes: await entry.file.arrayBuffer()
    })));

    setStatus("Converting with LibreOffice…", "Running in your browser");
    const outputs = await convert(inputs, "pdf");
    const outputMap = new Map(outputs.map((output) => [output.name.toLowerCase(), output]));

    let successes = 0;
    for (const entry of entries) {
      const output = outputMap.get(entry.expectedOutput.toLowerCase());
      if (!output) continue;
      const signature = new TextDecoder().decode(new Uint8Array(output.bytes, 0, Math.min(5, output.bytes.byteLength)));
      if (signature !== "%PDF-") continue;
      addResultRow(output, entry.downloadName);
      successes++;
    }

    if (!successes) {
      throw new Error("LibreOffice did not produce a valid PDF. The document may be damaged or use an unsupported feature.");
    }

    const failed = entries.length - successes;
    resultsTitle.textContent = failed ? "Some PDFs are ready" : "Your PDFs are ready";
    resultsSummary.textContent = failed
      ? `${successes} converted · ${failed} could not be converted`
      : `${successes} document${successes === 1 ? "" : "s"} converted successfully`;
    resultsSection.hidden = false;
    setStatus("Conversion complete", `${successes} PDF${successes === 1 ? "" : "s"} created`, true);

    if (failed) showError("One or more documents could not be converted. The successful PDFs are ready above.");
  } catch (error) {
    setStatus("Conversion stopped", "No document was uploaded", true, true);
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    running = false;
    updateQueue();
  }
}

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});

browseButton.addEventListener("click", (event) => {
  event.stopPropagation();
  fileInput.click();
});

dropZone.addEventListener("click", (event) => {
  if (event.target.closest("button")) return;
  fileInput.click();
});

dropZone.addEventListener("keydown", (event) => {
  if (event.target !== dropZone) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("drag-over");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("drag-over");
  });
}
dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer?.files));

clearButton.addEventListener("click", () => {
  if (running) return;
  queue = [];
  updateQueue();
  clearError();
});
convertButton.addEventListener("click", runConversion);

const themeToggle = $("themeToggle");
const themes = ["forest", "alpine", "purple"];
themeToggle.addEventListener("click", () => {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  const current = root.dataset.theme || "forest";
  const index = themes.indexOf(current);
  const next = themes[(index + 1) % themes.length];
  root.dataset.theme = next;
  themeToggle.textContent = `Theme: ${next.charAt(0).toUpperCase() + next.slice(1)}`;
  const themeColours = { forest: "#04140d", alpine: "#041718", purple: "#11001c" };
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColours[next]);
  setTimeout(() => root.classList.remove("theme-switching"), 500);
});

window.addEventListener("pagehide", revokeDownloads);

updateQueue();
themeToggle.textContent = "Theme: Forest";
