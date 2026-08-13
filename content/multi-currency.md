---
title: Multi-currency invoicing
---

# Multi-currency invoicing

Multi-currency is available on **Studio and Agency**. Solo accounts bill in a single currency.

## Supported currencies

**34 currencies**, including USD, EUR, GBP, CAD, AUD, NZD, CHF, SEK, NOK, DKK, PLN, CZK, JPY, SGD, HKD, INR, BRL, MXN, and ZAR. The full list is in **Settings → Currencies**.

## How it works

Each client has a default currency. Every invoice for that client is issued in it, and the client sees only their own currency — no conversion is shown on the invoice.

Your reporting dashboard converts everything back to your account's base currency so revenue totals are comparable.

## Exchange rates

Rates come from the **European Central Bank**, refreshed once daily at **16:00 CET**. The rate used on an invoice is the rate on the day the invoice was **issued**, and it is frozen at that point — later rate movements never retroactively change an issued invoice.

Reporting for unpaid invoices uses the issue-date rate. When an invoice is paid, the amount is re-recorded at the rate on the payment date, and the difference appears as an exchange gain or loss line in reports.

## Payment provider conversion

Stripe and PayPal do their own conversion when the payer's card currency differs from the invoice currency, and they charge their own conversion fees for it. Those fees are not visible to Alderpost and are not shown in your reports.

## Changing a client's currency

Changing a client's currency affects new invoices only. Issued invoices keep the currency they were created in and cannot be converted.
