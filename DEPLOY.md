# Deploying onenasscom

The app runs on one Cloudflare account. It uses Workers with static assets, a D1 database, a Durable Object for live updates, Email Sending for sign-in codes, and a cron trigger for mailings. Run every command from the repository root after `npm ci`.

## 1. Move onenasscom.in onto Cloudflare DNS

Cloudflare Registrar does not support `.in`, so the registration stays at Namecheap. Only DNS moves to Cloudflare.

1. In the Cloudflare dashboard, open **Domains > Add a domain**. Enter `onenasscom.in` and choose the Free plan.
2. Note the two nameservers Cloudflare assigns.
3. In Namecheap, open **Domain List > onenasscom.in > Manage > Nameservers**. Choose **Custom DNS**, enter the two Cloudflare nameservers and save.
4. Wait until Cloudflare shows the domain as **Active**. This is usually within an hour, but can take up to 24 hours.

## 2. Create the database and apply migrations

```bash
npx wrangler d1 create onenasscom
```

Copy the `database_id` it prints into `wrangler.jsonc`, replacing the zeros. Then:

```bash
npx wrangler d1 migrations apply onenasscom --remote
```

## 3. Set the secrets

Each command prompts for the value. Nothing is stored in the repository.

| Secret | Value |
|---|---|
| `SESSION_SECRET` | A long random string, for example from `openssl rand -base64 48` |
| `OWNER_EMAILS` | The superadmin email address or addresses, comma-separated |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 4 |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | From step 5 |

```bash
npx wrangler secret put SESSION_SECRET
```

Repeat for each secret in the table.

## 4. Google sign-in

1. In Google Cloud Console, open **APIs & Services > OAuth consent screen**. Set it up as External, with app name onenasscom.
2. Open **Credentials > Create credentials > OAuth client ID**. Choose **Web application**.
3. Add the authorised redirect URI `https://onenasscom.in/auth/callback/google`.
4. Put the client ID and secret into the secrets from step 3.

## 5. Microsoft sign-in

1. Ask Nasscom IT to register an app in Nasscom's Microsoft Entra ID. Under supported account types, choose **any organizational directory and personal Microsoft accounts**.
2. Add a **Web** redirect URI: `https://onenasscom.in/auth/callback/microsoft`.
3. Create a client secret. Put the client ID and secret into the secrets from step 3.
4. Set `MS_TENANT_ID` in `wrangler.jsonc` to Nasscom's tenant ID.

Microsoft sign-in accepts only two kinds of account:
- Work accounts from that one tenant.
- Personal Microsoft accounts.

People at other organisations use Google or an email code. This is deliberate: another organisation can put any email address on its accounts, so trusting them would let someone pose as a Nasscom admin.

## 6. Email sign-in codes

```bash
npx wrangler email sending enable onenasscom.in
```

Add the DNS records it asks for. Cloudflare can add them for you when the zone is on the same account.

On the Workers Free plan, Email Sending only reaches verified addresses. Sending codes to anyone who signs up needs the **Workers Paid plan** (USD 5 per month).

## 7. Deploy

```bash
npm run deploy
```

This builds the front end, applies any new migrations and deploys the Worker. Once the zone is Active, attach the domain by adding this to `wrangler.jsonc`, then run `npm run deploy` again:

```jsonc
"routes": [{ "pattern": "onenasscom.in", "custom_domain": true }],
"workers_dev": false
```

## 8. First sign-in

1. Open `https://onenasscom.in/login` and sign in with an address listed in `OWNER_EMAILS`. That account becomes the Superadmin.
2. On Home, choose **Create the starter spaces**.
3. Import each sheet from its space's **Import** button.
4. In **Manage > People and access**, change Nasscom team members from User to Admin after they have signed up once. You can also add them there in advance.

## Mass mailing (after approval)

Mailings stay switched off (`MAIL_PROVIDER` is `none`) until leadership approves a sender. To send through Microsoft 365:

1. Ask Nasscom IT to give the app registration from step 5 the Microsoft Graph application permission `Mail.Send`, with admin consent.
2. IT should limit that permission to the sending mailbox only. Exchange can restrict an app's mail access to named mailboxes.
3. Set `MAIL_FROM` to that mailbox and `MAIL_PROVIDER` to `graph`, then deploy.

## Security defaults

- **Roles:** every sign-up is a User with public access only. Only the Superadmin can grant Admin, publish a page or archive a space. Every change is in the audit log.
- **Sessions:** HttpOnly, Secure cookies that expire after 12 hours. Every change request must carry an anti-forgery token and come from the same site.
- **Rate limits:** 10 sign-in attempts per minute per address, and 600 API requests per minute per user or visitor.
- **Browser protections:** a strict Content Security Policy with no inline scripts, plus HSTS, no framing and no MIME sniffing.
- **Public pages:** they show only fields marked Public and records in a stage with a public label.
- **Search engines:** told not to index the site (`robots.txt` and a `noindex` tag). Lift that for the public pages when you want them found.
