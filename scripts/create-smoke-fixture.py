#!/usr/bin/env python3
"""Create a tiny, deterministic Word document for the browser conversion test."""
from pathlib import Path
import sys
from docx import Document

destination = Path(sys.argv[1])
destination.parent.mkdir(parents=True, exist_ok=True)

document = Document()
document.add_heading("doc-to-pdf conversion test", level=1)
document.add_paragraph(
    "This document is a browser-side conversion smoke test. "
    "The text should remain present in the resulting PDF."
)
table = document.add_table(rows=1, cols=2)
table.style = "Table Grid"
table.cell(0, 0).text = "Feature"
table.cell(0, 1).text = "Expected"
row = table.add_row().cells
row[0].text = "Local conversion"
row[1].text = "PDF output"

document.save(destination)
print(f"Created {destination}")
