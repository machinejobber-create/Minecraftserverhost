# Tree Host team email, as an assistant connection

Lets an assistant (Claude, or anything that speaks MCP) **read** the team inboxes — `support@`, `billing@`,
`dmca@`, `promotion@` — and **draft** replies. It **cannot send**. Turning sending on is a deliberate,
separate decision, described at the bottom.

It talks to the site's own API over HTTPS with an API token. Nothing new is stored, and the connector
never writes to the mailbox.

## Set it up

### 1. Make the account the assistant signs in as

Don't use your own account: a token made from it would inherit *your* permissions, including sending.

1. Sign up a normal account for it (for example `assistant@treehost.online`).
2. As the Owner, open **Staff Console → People**, find it, and set its role to **Assistant**.
   That role is exactly `console.access` + `mail.read`: it can read the team inboxes and nothing else.
   It cannot send email, see customers, open servers or touch billing.

### 2. Make the token

Sign in as that account → **Account → API tokens → New token** (call it "mail connector"). Copy it once.

### 3. Point the connector at it

```jsonc
// Claude Code:  .mcp.json   ·   Claude Desktop:  claude_desktop_config.json
{
  "mcpServers": {
    "tree-host-mail": {
      "command": "node",
      "args": ["D:/Tree Host Updated/Tree-Host/tools/mail-mcp/server.js"],
      "env": {
        "TREEHOST_URL": "https://demo.treehost.online",
        "TREEHOST_TOKEN": "th_..."
      }
    }
  }
}
```

Keep the token out of git — it is a password for that inbox.

## What the assistant can do

| Tool | What it does | Writes anything? |
|---|---|---|
| `mailbox_overview` | Which inboxes it can read, and unread counts | no |
| `list_threads` | List conversations: by inbox, open/closed, search, assigned | no |
| `read_thread` | One conversation in full, every message | no (doesn't even mark it read) |
| `draft_reply` | Writes a reply and hands it back as text to review | no — the draft only exists in the answer |
| `send_reply` | Actually sends | refused by default, see below |

`draft_reply` is the one to use day to day: the assistant reads the email, writes the reply, and a person
sends it from **Staff Console → Mail** after reading it.

## Sending stays behind two locks

`send_reply` only works if **both** are open, and neither can be opened by the assistant:

1. **The site.** With the **Assistant** role the server refuses: `403 You can read this inbox but not
   answer from it.` To allow it, the Owner ticks **"Answer team email"** (`mail.send`) for that role in
   **Staff Console → Roles & permissions**. That tick *is* the approval — a person makes it, in the UI,
   and it is logged like any other role change.
2. **The connector.** It must have been started with `TREEHOST_MAIL_ALLOW_SEND=1`, and every call must
   pass `confirm: true`.

Out of the box both are shut, so the connection is read-only. Even with lock 2 opened, lock 1 still
refuses — the connector cannot talk the site into sending.

## Check it works

```
npm run test:mail-mcp
```

Starts a throwaway Tree Host, makes an Assistant-role account and a token, files a real inbound email
through the signed Resend webhook, then drives the connector over stdio exactly like a client would:
reading and drafting succeed, and sending is refused twice — once by the connector, once by the site.

## Notes

- Mail arrives from Resend at `POST /api/mail/inbound` (signed). The connector only reads what's already
  filed, so it works the same whether Resend is live or not.
- Reading a staff member's *personal* work inbox needs `mail.staff.read`, which the Assistant role does
  not have, so the connection only ever sees the shared team inboxes.
- The token is tied to that one account. Deleting it in **Account → API tokens** cuts the connection off
  instantly.
