import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const fixture = process.argv[2];
const baseUrl = process.env.DOC_TO_PDF_URL || "http://127.0.0.1:8765/";
assert.ok(fixture, "Pass the generated .docx fixture path as the first argument.");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ acceptDownloads: true });
page.setDefaultTimeout(180000);

const pageErrors = [];
const consoleErrors = [];
const requestFailures = [];
const badResponses = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("requestfailed", (request) => requestFailures.push({
  url: request.url(),
  error: request.failure()?.errorText
}));
page.on("response", (response) => {
  if (response.status() >= 400) badResponses.push({
    status: response.status(),
    url: response.url()
  });
});

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(await page.title(), "doc-to-pdf");

  // Check the signature treatment itself, not just the conversion workflow.
  await page.waitForFunction(() => {
    const canvas = document.querySelector("#networkCanvas");
    return canvas instanceof HTMLCanvasElement && canvas.width > 0 && canvas.height > 0;
  });
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  const visualState = await page.evaluate(() => {
    const canvas = document.querySelector("#networkCanvas");
    const context = canvas.getContext("2d");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let visiblePixels = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 48) visiblePixels++;
    }
    return {
      brandDoc: getComputedStyle(document.querySelector(".brand-accent")).color,
      brandPdf: getComputedStyle(document.querySelectorAll(".brand-accent")[1]).color,
      pdfHeading: getComputedStyle(document.querySelector(".pdf-heading")).color,
      canvasOpacity: Number(getComputedStyle(canvas).opacity),
      visiblePixels
    };
  });
  assert.equal(visualState.brandDoc, "rgb(76, 255, 154)");
  assert.equal(visualState.brandPdf, "rgb(76, 255, 154)");
  assert.equal(visualState.pdfHeading, "rgb(76, 255, 154)");
  assert.ok(visualState.canvasOpacity >= 0.65, "Signature network canvas is too faint.");
  assert.ok(visualState.visiblePixels > 100, "Signature network canvas did not draw visible particles/links.");

  await page.setInputFiles("#fileInput", fixture);
  assert.match(await page.locator("#queueCount").textContent(), /1 document selected/);
  assert.equal(await page.locator("#convertButton").isDisabled(), false);

  await page.locator("#convertButton").click();
  try {
    await page.waitForFunction(() => {
      const results = document.querySelector("#resultsSection");
      const error = document.querySelector("#errorMessage");
      return (results && !results.hidden) || (error && !error.hidden);
    }, { timeout: 90000 });
  } catch (cause) {
    const state = await page.evaluate(() => ({
      status: document.querySelector("#statusText")?.textContent,
      detail: document.querySelector("#statusDetail")?.textContent,
      error: document.querySelector("#errorMessage")?.textContent,
      controller: !!navigator.serviceWorker.controller,
      frames: Array.from(document.querySelectorAll("iframe")).map((frame) => {
        try {
          return {
            src: frame.src,
            title: frame.contentDocument?.title,
            readyState: frame.contentDocument?.readyState,
            loState: frame.contentWindow?.__loState || null,
            loLog: frame.contentWindow?.__loLog?.slice(-30) || [],
            module: !!frame.contentWindow?.Module,
            fs: !!frame.contentWindow?.FS
          };
        } catch (error) {
          return { src: frame.src, inspectionError: error.message };
        }
      })
    }));
    throw new Error("Conversion did not finish. Diagnostics: " + JSON.stringify({
      state, pageErrors, consoleErrors, requestFailures, badResponses,
      cause: cause.message
    }, null, 2));
  }

  const appError = await page.locator("#errorMessage").textContent();
  if (await page.locator("#errorMessage").isVisible()) {
    throw new Error("Converter reported an error: " + appError);
  }
  await page.locator("#resultList .download-link").waitFor({ state: "visible" });
  assert.equal(await page.locator("#outputEmpty").isVisible(), false, "PDF output pane did not replace its empty state.");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#resultList .download-link").click()
  ]);
  assert.match(download.suggestedFilename(), /\.pdf$/i);

  const filePath = await download.path();
  assert.ok(filePath, "Browser did not produce a downloadable file.");
  const bytes = await readFile(filePath);
  assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-", "Downloaded output is not a PDF.");
  assert.ok(bytes.length > 1000, "PDF output is unexpectedly small.");

  assert.deepEqual(pageErrors, [], "The page raised JavaScript errors.");
  console.log(`PASS: converted DOCX to a ${bytes.length}-byte PDF in Chromium.`);
} finally {
  await browser.close();
}
