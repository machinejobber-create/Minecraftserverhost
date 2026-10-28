# Tree Host roadmap

Updated December 16, 2026. This page describes the current project direction. Items marked planned are ideas, not launch promises or delivery dates.

## Available today

- **Guided dashboard tour:** new accounts can step through the main dashboard, and the tour can be replayed from the sidebar.
- **First-server checklist:** signed-in customers can track setup steps; progress is saved to their account.
- **Console diagnostics:** the dashboard can analyze visible console errors and suggest safe next steps without changing files.
- **Backup integrity:** new backups receive SHA-256 manifests, customers can run a verification, and the host checks each server's newest backup daily.
- **Backups:** manual and automatic backups are available, with restore-to-new-server support. Automatic backups keep a rolling set of seven.
- **Public system status:** [Tree Host Status](/status) shows service health, incident updates and uptime history.
- **Help center:** setup guides cover getting started, server software, mods, modpacks, SFTP, billing and troubleshooting.
- **Creator program:** creators can use referral links and earn commission under the published program.
- **Customer referrals:** customers can share a personal link; a successful first paid monthly plan earns the referrer a free 30-day Sapling plan.
- **Server showcase:** browse community servers on the [Servers page](/servers).

## Next priorities

These are the areas we're working toward. The order can change as we learn from testers and customers.

1. **Production restore drills:** verify that representative backups can actually boot in isolated temporary servers, including large worlds and modded setups.
2. **Deeper diagnostics:** improve log pattern coverage and add guided support handoff for errors the helper cannot identify.
3. **Public incident communication:** keep status updates useful, timely and clear about impact and resolution.
4. **Customer community:** improve the server showcase and make it easier to share community projects.

## How to suggest or vote on an idea

We don't publish fake vote counts or promise dates we can't guarantee. Send a feature request to [support@treehost.online](mailto:support@treehost.online?subject=Tree%20Host%20feature%20request). Tell us what you're trying to do and why it would help. We review requests alongside reliability and launch work.

## Production readiness

Production hosting is still pre-launch. Before opening broadly, we need to verify capacity, isolation, billing and cancellation flows, real restore drills, monitoring and disaster recovery on the actual production infrastructure. The staff runbook is in `staff-docs/production-readiness-audit.md`; run `npm run check:production-readiness` for configuration checks (not a substitute for the manual drills). The status page reflects monitored services; it is not a guarantee of future uptime.
