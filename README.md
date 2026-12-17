# doc-to-pdf

A small, privacy-first Word-to-PDF utility from AIGsniper's browser tools.

**Convert .doc and .docx files to PDF without uploading them.** LibreOffice runs locally in the visitor's browser through WebAssembly. The site is static: there is no conversion API, document storage, account, queue or per-file server bill.

## How it works

1. The site loads a compressed LibreOffice WebAssembly runtime from this repository's own GitHub Pages origin.
2. A service worker decompresses and caches the runtime in the browser.
3. The selected Word files are passed to LibreOffice's headless PDF exporter in a same-origin iframe.
4. The generated PDF bytes are returned to the page and downloaded.

The document itself never leaves the device. The runtime is a separate download; the first conversion downloads approximately 80 MB, then the browser can reuse its cached copy.

## Browser support

The current runtime uses WebAssembly JSPI. Use a current version of **Chrome or Edge 137+**. The app checks for the required browser feature before starting a conversion. Service Workers and the Compression Streams API are also required.

## Run locally

The runtime binaries are not committed to Git. Fetch the pinned upstream release, then serve the folder over localhost:

```sh
bash scripts/fetch-runtime.sh .
python3 -m http.server 8000
```

Open http://localhost:8000. Do not open index.html directly as a file; the service worker needs an HTTP(S) origin.

## Deploy

The GitHub Actions workflow downloads and checksum-verifies the pinned runtime, then publishes the static site to GitHub Pages. In repository settings, choose **Settings → Pages → Build and deployment → GitHub Actions**.

No server-side application or secret is required.

## Third-party software

The conversion engine is LibreOffice compiled to WebAssembly by [eze-paz/libreoffice-wasm](https://github.com/eze-paz/libreoffice-wasm), pinned to release [v0.2.0](https://github.com/eze-paz/libreoffice-wasm/releases/tag/v0.2.0). Its browser bridge files are MIT-licensed; the LibreOffice binaries are distributed under the Mozilla Public License 2.0 and contain third-party components with their own notices. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the accompanying license files.

The first-party interface and application code are © 2026 AIGsniper. All rights reserved. Public visibility of this repository does not grant permission to reuse the first-party code.
