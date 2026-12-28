# File Editor

A Word-style editor for CVs that opens PDF and Word files and saves both.
Everything runs in the browser; no file is uploaded.

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5280.

## Check it

```bash
npm test
npm run build
```

## Using it

- **Save PDF** opens the print window: choose "Save as PDF" as the printer. Turn off "Headers and footers".
- **Open PDF** turns the text into an editable document and shows the original beside it.
- **Date ⇥** moves the selected text to the far side of its line.

## Limits

- A PDF has no paragraphs or styles inside, so they are guessed. Pictures, colours and drawn lines
  are not carried over, and two-column designs become one column.
- Scanned PDFs (pictures of pages) cannot be edited.
- Only `.docx` Word files open, not the old `.doc`.
- Not included: tracked changes, comments, footnotes, columns, mail merge.
