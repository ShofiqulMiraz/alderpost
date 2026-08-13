---
title: Connecting Stripe
---

# Connecting Stripe

Stripe lets your clients pay invoices by card, Apple Pay, Google Pay, and bank debit.

## Connecting your account

1. Go to **Settings → Payments**.
2. Click **Connect Stripe**.
3. You are sent to Stripe to sign in or create an account.
4. Approve the connection and you are returned to Alderpost.

The whole flow takes about two minutes. If you already have a Stripe account, use it — you do not need a new one.

## Fees

Alderpost charges **no platform fee** on payments. You pay Stripe's standard rates directly:

- 2.9% + $0.30 per successful card charge (US)
- +1.5% for cards issued outside your country
- +1% if currency conversion is involved

## Payout timing

Stripe pays out on a rolling schedule:

- **2 business days** for US accounts
- **3 business days** for UK, EU, and Australian accounts
- **7 business days** for the first payout on a brand-new Stripe account

Alderpost marks an invoice paid the moment the charge succeeds, not when Stripe pays out to your bank.

## Disconnecting

**Settings → Payments → Disconnect**. Existing paid invoices are unaffected. Unpaid invoices that already went out keep working for 30 days, then their payment links expire.

## Troubleshooting

If the **Pay** button on an invoice does nothing, the most common cause is that your Stripe account has not finished onboarding — Stripe requires a bank account and identity verification before it will accept live charges. Check for a red banner at the top of **Settings → Payments**.
