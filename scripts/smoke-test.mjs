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
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(await page.title(), "doc-to-pdf");

  await page.setInputFiles("#fileInput", fixture);
  assert.match(await page.locator("#queueCount").textContent(), /1 document selected/);
  assert.equal(await page.locator("#convertButton").isDisabled(), false);

  await page.locator("#convertButton").click();
  await page.waitForFunction(() => {
    const results = document.querySelector("#resultsSection");
    const error = document.querySelector("#errorMessage");
    return (results && !results.hidden) || (error && !error.hidden);
  }, { timeout: 180000 });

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
