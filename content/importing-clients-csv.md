---
title: Importing clients from CSV
---

# Importing clients from CSV

Bring your client list over from a spreadsheet or another invoicing tool.

## Where to start

**Clients → Import → Upload CSV**. There is a downloadable template on that screen with the correct headers already in place.

## Required columns

- `name`
- `email`

## Optional columns

`company`, `address_line_1`, `address_line_2`, `city`, `state`, `postal_code`, `country`, `tax_id`, `currency`, `payment_terms`, `notes`

Column order does not matter. Unrecognised columns are ignored, and Alderpost tells you which ones it skipped before you confirm the import.

## Format rules

- **File size limit: 5 MB**
- **Row limit: 2,000 clients per file.** Split larger lists across several files.
- Encoding must be **UTF-8**. Excel's "CSV (Comma delimited)" export often writes Windows-1252 — use "CSV UTF-8" instead, or accented characters will import as garbled text.
- `country` should be a two-letter ISO code (`US`, `GB`, `DE`).
- `currency` should be a three-letter ISO code (`USD`, `EUR`, `GBP`).
- `payment_terms` is a whole number of days, e.g. `30`.

## Duplicates

Alderpost matches on **email address**. If a row's email already exists on a client in your account, that row is skipped and reported in the summary rather than creating a second client. Rows with no email at all are rejected.

## Preview and undo

Every import shows a preview of the first 10 rows before anything is written. After importing, **Clients → Import → History** lets you undo an entire import for **24 hours**. After 24 hours you have to delete clients individually.
