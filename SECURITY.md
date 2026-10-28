# Security Policy

## Reporting a vulnerability

**Email `security@treehost.online`**. It is read in the Staff Console by the people who can act on a report, and
by nobody else.
Please do not open a public issue for a security problem.

Include what you found, how to reproduce it, and what an attacker could do with it. Screenshots or a short recording
help. We aim to acknowledge within **2 working days** and to give you our assessment within **7 days**. We are a very
small team — if you hear nothing in 7 days, send a reminder; it means the first message did not arrive.

The full policy, including safe harbour and what is in and out of scope, is at
**<https://treehost.online/security>** and **`/.well-known/security.txt`**.

### What we ask

- Test only against **your own account and your own servers**.
- **No denial-of-service, spam or load testing.** Other people's game servers share the machines.
- **Do not social-engineer our staff.** Asking support to run, open or paste something for you, or sending payloads
  through support chat, is not testing us — it is testing a person. Email the security address instead.
- **Stop at proof.** Do not read, change, keep or publish anyone else's data.

If you follow this in good faith we will not pursue legal action, and we will work with you to get it fixed.

## Supported versions

Tree Host is a hosted service, not a product you install. **Only what is deployed from `main` is supported** — there
are no maintained release branches, and fixes ship to production rather than being backported.

## Where the security-relevant code lives

Useful if you are reading the repository rather than probing the service:

| Area | File |
|---|---|
| Sign-in, sessions, rate limiting, IP blocking | [`src/auth.js`](src/auth.js) |
| Two-factor codes | [`src/totp.js`](src/totp.js) |
| Roles and permissions | [`src/rbac.js`](src/rbac.js) |
| Security posture checks (the Staff Console's risk check) | [`src/security.js`](src/security.js) |
| Attack detection in anything customers send us | [`src/threat-watch.js`](src/threat-watch.js) |
| What may be attached to a support chat, and how it is served | [`src/attachments.js`](src/attachments.js) |
| SFTP access, chroot, quota, brute-force counting | [`src/sftp.js`](src/sftp.js) |
| Account linking (OAuth state/nonce) and the bot API | [`src/discord-link.js`](src/discord-link.js) |
| Headers, CSP, host allowlist, routing | [`src/server.js`](src/server.js) |

Internal practice — key handling, access reviews, incident response, retention — is documented for staff in
[`staff-docs/security-policy.md`](staff-docs/security-policy.md).

## Secrets

Nothing in this repository is a live credential. Every key is read from the environment
(see [`render.yaml`](render.yaml) for the list and [`deploy/tree-host.env.example`](deploy/tree-host.env.example) for
the shape). If you believe a real secret has been committed, treat that as a vulnerability and email the security
address rather than opening an issue — we will rotate it first and thank you properly afterwards.
