---
title: Taxes and VAT
---

# Taxes and VAT

## Adding tax rates

Create rates at **Settings → Taxes**. Each rate has a name, a percentage, and an optional registration number that prints on the invoice. You can save as many rates as you need.

Rates can be applied to a whole invoice or to individual line items, which is what you want when some of your services are zero-rated and others are not.

## Compound tax

Two taxes can be stacked, with the second calculated on the total including the first. This is used in Canada for GST + QST. Enable it with the **Compound** toggle on the second rate.

## EU VAT and reverse charge

If your client is in another EU country and has supplied a valid VAT number, set their tax treatment to **Reverse charge** on the client record. The invoice then shows 0% VAT and prints the line "VAT reverse charged — Article 196, Directive 2006/112/EC".

Alderpost validates EU VAT numbers against the European Commission's VIES service when you save them. If VIES is unavailable the number is saved unvalidated and flagged for you to re-check.

## What Alderpost does not do

Alderpost is not a tax filing service. It does not:

- File VAT returns or VAT OSS/MOSS submissions on your behalf
- Register you for tax in any jurisdiction
- Determine which rate legally applies to a given sale
- Handle US sales tax nexus calculations

It records what you tell it and produces reports your accountant can file from. **Settings → Reports → Tax summary** gives a per-rate breakdown for any date range, exportable as CSV.
