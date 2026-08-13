---
title: Why an invoice email bounced
---

# Why an invoice email bounced

When an invoice email fails to deliver, the invoice shows a red **Bounced** badge in your invoice list, and you get a notification. The invoice itself is still valid — only the email failed.

## Seeing the reason

Open the invoice and click **Delivery log**. It shows every send attempt, the timestamp, and the exact reason the receiving mail server gave.

## Hard bounces

A hard bounce is permanent. Alderpost will not retry it. Causes:

- **Address does not exist** — a typo, or the person left the company. Fix the address on the client record and resend.
- **Domain does not exist** — the whole domain is wrong or expired.
- **Blocked sender** — the recipient's server rejected our sending domain outright.

## Soft bounces

A soft bounce is temporary. Alderpost retries automatically **3 times over 24 hours** — after 15 minutes, 4 hours, and 24 hours. Causes:

- Mailbox full
- Receiving server temporarily down
- Message too large (an invoice with many large attachments)

If all three retries fail, the invoice is marked as a hard bounce.

## Delivered but not seen

If the log says **Delivered** but your client says they never got it, it is almost always a spam filter. Ask them to check their spam or junk folder and to allow **notifications@alderpost.com**, which is the address all invoice emails are sent from.

## Sending a copy yourself

If email keeps failing, open the invoice and use **Share → Copy payment link**. That link works in any channel — Slack, WhatsApp, a client portal — and lets them view and pay without email being involved at all.
