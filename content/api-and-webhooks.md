---
title: API and webhooks
---

# API and webhooks

API access is **Agency only**.

## Authentication

Create a key at **Settings → API → Create key**. The key is shown once, at creation — it is not retrievable afterwards, so store it before closing the dialog. Lost keys are revoked and replaced, not recovered.

Pass it as a bearer token:

```
Authorization: Bearer alp_live_xxxxxxxx
```

Keys are scoped read-only or read-write, and up to **10 keys** can be active at once so you can rotate without downtime.

## Base URL and version

```
https://api.alderpost.com/v1
```

The version is in the path. Breaking changes ship as a new version; `v1` gets at least **12 months' notice** before any retirement.

## Rate limits

**120 requests per minute** per key. Exceeding it returns `429` with a `Retry-After` header in seconds. Bulk operations should use the batch endpoints rather than looping single requests.

## Resources

`/clients`, `/invoices`, `/estimates`, `/payments`, `/time_entries`, `/expenses`. All support list, retrieve, create, and update. List endpoints are cursor-paginated, 50 records per page by default and 200 at most.

## Webhooks

Register endpoints at **Settings → API → Webhooks**. Events include `invoice.sent`, `invoice.paid`, `invoice.overdue`, `invoice.bounced`, `estimate.accepted`, `estimate.declined`, and `payment.received`.

Every delivery is signed with an HMAC-SHA256 signature in the `Alderpost-Signature` header — verify it against your endpoint's signing secret before trusting the payload.

Failed deliveries retry **5 times with exponential backoff** over roughly 24 hours. An endpoint that fails every delivery for 7 consecutive days is disabled automatically and you are emailed.

## Sandbox

A sandbox environment with separate keys is available at `https://api-sandbox.alderpost.com/v1`. Sandbox data is wiped every 30 days.
