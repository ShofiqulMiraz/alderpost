---
title: Security and data handling
---

# Security and data handling

## Encryption

Data is encrypted **at rest with AES-256** and **in transit with TLS 1.3**. Older TLS versions are refused.

## Where your data lives

You choose a data region when you create the account:

- **EU** — Frankfurt, Germany
- **US** — Northern Virginia

Your data stays in the region you picked. The region cannot be changed after signup; moving requires exporting and creating a new account.

## Card details

Alderpost never sees or stores your clients' card numbers. Payment details go directly to Stripe or PayPal, both PCI DSS Level 1 certified. What Alderpost stores is a token that identifies the payment, not the card.

## Compliance

- **SOC 2 Type II** — audited annually; the current report is available under NDA
- **GDPR** — a Data Processing Agreement is available at **Settings → Legal → DPA** and can be signed in-app
- **PCI DSS** — handled by Stripe and PayPal, since card data never reaches our systems

## Backups

Full backups run daily and are retained for **30 days**. Point-in-time recovery covers the last **7 days**. Backups are encrypted and stored in the same region as your live data.

## Access controls

Two-factor authentication is available on all plans, and Owners and Admins can require it account-wide. Sessions expire after **30 days** of inactivity. Every sign-in, invoice send, and settings change is written to an audit log, which Agency accounts can view at **Settings → Security → Audit log** and export.

## Sub-processors

The current list of sub-processors is published at **Settings → Legal → Sub-processors**. We give 30 days' notice before adding a new one.
