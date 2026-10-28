# Tree Host production-readiness audit

This is an operational sign-off checklist, not a claim that production has passed. Complete it against the actual production host and record evidence before accepting broad paid traffic.

Run the local environment checks with:

```sh
npm run check:production-readiness
```

The script reports configuration and host-level signals only. A green result does not prove tenant isolation, payment correctness, backup recoverability, uptime or disaster recovery.

## 1. Hosting capacity and isolation

- [ ] Confirm the production machine is purchased/rented and record provider, region, CPU, RAM, disk and network limits.
- [ ] Measure idle overhead and per-server RAM/CPU/disk use with realistic Paper, Fabric and modpack workloads.
- [ ] Load-test the expected concurrent server count; define hard capacity and stop accepting new allocations before overcommit.
- [ ] Verify each customer server has its own container/process boundary, filesystem scope, CPU/RAM limits and network allocation.
- [ ] Attempt cross-server file access, process inspection, port access and privilege escalation using two separate customer accounts.
- [ ] Verify container capabilities, mounts, seccomp/AppArmor (where available), non-root execution and Docker socket access.
- [ ] Confirm game ports are allocated uniquely and firewall rules expose only intended ports.
- [ ] Test host-agent disconnect, restart, stale status and recovery behavior.

Evidence: provider order, capacity test output, isolation test report, firewall/port allocation review.

## 2. Billing and account lifecycle

- [ ] Verify Stripe is in live mode and the webhook signing secret matches the production endpoint.
- [ ] Test new monthly checkout, first invoice, renewal, failed payment, grace period, recovery, cancellation and deletion.
- [ ] Test duplicate and out-of-order webhook delivery; verify each event is idempotent.
- [ ] Confirm checkout abandonment releases reserved capacity.
- [ ] Confirm refunds and chargebacks update access and creator/referral rewards correctly.
- [ ] Verify customer portal, payment-method changes, tax/invoice details and cancellation wording.
- [ ] Verify no card data is stored by Tree Host.
- [ ] Verify account deletion/export, email verification and staff MFA enforcement.

Evidence: Stripe test/live event IDs (redacted), billing state transitions, refund/cancellation test results.

## 3. Backups and disaster recovery

- [ ] Confirm backup storage is on persistent storage separate from the ephemeral app filesystem.
- [ ] Confirm every new backup receives a SHA-256 manifest and the scheduled verifier checks the newest backup for each server daily.
- [ ] Review failed checksum alerts and ensure a failed backup is never presented as safe to restore.
- [ ] Restore a representative small world into an isolated temporary server and confirm it starts.
- [ ] Restore a large world and a modded server, including plugin/mod configuration and dimensions.
- [ ] Test restoring one file, one folder, and a backup into a new server.
- [ ] Simulate loss of the application host and recover from the backup storage without using the original host.
- [ ] Record recovery time objective (RTO) and recovery point objective (RPO), and repeat the drill after major storage changes.

Important: the automated checksum job verifies stored file contents. It does not run a restore drill or prove Minecraft can boot from the backup. Restore drills must be performed in an isolated environment with enough temporary disk capacity.

## 4. Monitoring and incident response

- [ ] Confirm the public status page reflects actual production monitoring, not only application process health.
- [ ] Alert on host CPU/RAM/disk pressure, container exits, repeated crashes, port exhaustion, backup failures and billing webhook failures.
- [ ] Test alert delivery to the on-call staff channel and email.
- [ ] Document who acknowledges incidents, how status updates are posted and when customers are notified.
- [ ] Run a simulated incident and verify the status page, internal alerts and customer communications.
- [ ] Verify logs exclude passwords, session cookies, API keys, full payment data and other secrets.
- [ ] Define retention and access controls for application, security and billing logs.

## 5. Security and abuse

- [ ] Run dependency and secret scanning on the release commit.
- [ ] Review authentication, MFA, RBAC and staff support access.
- [ ] Verify customer-owned file operations cannot traverse paths or follow symlinks outside server directories.
- [ ] Test upload size/type validation, archive extraction limits and malware/abuse handling.
- [ ] Test rate limits, signup abuse, referral self-referral and reward farming controls.
- [ ] Confirm incident/security reporting and account appeal workflows.
- [ ] Review data retention, privacy, terms, acceptable use and ad policies against actual product behavior.

## 6. Launch sign-off

- [ ] All critical tests above have evidence attached.
- [ ] No unresolved critical/high security findings.
- [ ] Support coverage and escalation contacts are active.
- [ ] Capacity headroom is reserved for growth and incidents.
- [ ] Backup restore drill has passed on the production-equivalent host.
- [ ] Owner approval recorded.

Sign-off record:
- Release commit:
- Production host / region:
- Capacity tested:
- Isolation test date:
- Last successful restore drill:
- RTO / RPO:
- Outstanding risks:
- Approved by / date:
