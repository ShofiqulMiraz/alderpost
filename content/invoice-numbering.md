---
title: Invoice numbering
---

# Invoice numbering

Configure numbering at **Settings → Invoices → Numbering**.

## The parts of a number

An invoice number is built from three pieces:

- **Prefix** — free text, up to 10 characters, e.g. `INV-` or `ALD/`
- **Padding** — how many digits the sequence is padded to, 1 to 8. With padding 4, invoice 12 prints as `0012`.
- **Sequence** — the counter itself

So a prefix of `INV-` with padding 4 produces `INV-0001`, `INV-0002`, and so on.

## Date tokens

The prefix accepts `{YYYY}`, `{YY}`, and `{MM}`, replaced at the moment the invoice is issued. A prefix of `{YYYY}-` with padding 3 produces `2026-001`.

## Setting the starting number

Change the next number at any time, as long as the new value is **higher than your highest existing invoice number**. This matters when you are migrating from another tool and need to continue an existing sequence rather than restart at 1.

You cannot lower the counter, because that would let two invoices share a number.

## Annual reset

Switch on **Reset sequence annually** and the counter returns to 1 on 1 January. Combine it with a `{YYYY}` prefix so numbers stay unique across years.

## Per-client sequences

Agency accounts can give a client their own independent sequence, set on the client record. Useful when a client requires their own unbroken run of numbers for their audit.

## Gaps and drafts

Numbers are assigned when an invoice is **issued**, not when the draft is created, so abandoned drafts never leave gaps. Deleting an issued invoice does leave a gap; most jurisdictions require this, which is why Alderpost does not renumber to close it. Voiding rather than deleting keeps the record visible with a zero balance.
