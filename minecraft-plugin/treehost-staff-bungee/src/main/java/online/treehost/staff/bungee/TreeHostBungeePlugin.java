package online.treehost.staff.bungee;

import net.md_5.bungee.api.CommandSender;
import net.md_5.bungee.api.ServerPing;
import net.md_5.bungee.api.chat.TextComponent;
import net.md_5.bungee.api.connection.PendingConnection;
import net.md_5.bungee.api.connection.ProxiedPlayer;
import net.md_5.bungee.api.event.ChatEvent;
import net.md_5.bungee.api.event.LoginEvent;
import net.md_5.bungee.api.event.PreLoginEvent;
import net.md_5.bungee.api.event.ProxyPingEvent;
import net.md_5.bungee.api.event.ServerKickEvent;
import net.md_5.bungee.api.plugin.Command;
import net.md_5.bungee.api.plugin.Listener;
import net.md_5.bungee.api.plugin.Plugin;
import net.md_5.bungee.event.EventHandler;
import net.md_5.bungee.event.EventPriority;
import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.model.MaintenanceConfig;
import online.treehost.staff.core.model.MotdConfig;
import online.treehost.staff.core.model.ReportReason;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.report.ReportClient;
import online.treehost.staff.core.roster.DualIdentityVerifier;
import online.treehost.staff.core.security.ModerationInterceptor;
import online.treehost.staff.core.util.ColorCodec;
import online.treehost.staff.core.util.Messages;

import java.util.Locale;
import java.util.UUID;

/**
 * BungeeCord & Waterfall proxy entrypoint and listener for TreeHostStaff.
 */
public final class TreeHostBungeePlugin extends Plugin implements Listener {

    private TreeHostCoreEngine engine;

    @Override
    public void onEnable() {
        boolean onlineMode = getProxy().getConfig().isOnlineMode();
        this.engine = new TreeHostCoreEngine(
                getProxy().getName(),
                getProxy().getVersion(),
                getDataFolder(),
                RosterSnapshot.DEFAULT_ROSTER_URL,
                onlineMode,
                false,
                getLogger()
        );
        this.engine.start();

        getProxy().getPluginManager().registerListener(this, this);
        getProxy().getPluginManager().registerCommand(this, new ProxyStaffChatCommand("sc", "thchat"));
        getProxy().getPluginManager().registerCommand(this, new ProxyInfoCommand("thinfo"));
        getProxy().getPluginManager().registerCommand(this, new ProxyReportCommand("report"));
        getProxy().getPluginManager().registerCommand(this, new ProxyReportReplyCommand("reportreply"));
        getLogger().info("[TreeHostStaff] BungeeCord/Waterfall proxy protection enabled (" + engine.getSyncSummaryLine() + ")");
    }

    @Override
    public void onDisable() {
        if (engine != null) {
            engine.shutdown();
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onPreLogin(PreLoginEvent event) {
        PendingConnection conn = event.getConnection();
        if (conn == null) return;
        String name = conn.getName();
        boolean online = conn.isOnlineMode();

        if (!online) {
            StaffEntry candidate = engine.getSnapshot().findByName(name);
            if (candidate != null && candidate.getRole().hasStaffPowers()) {
                event.setCancelReason(TextComponent.fromLegacyText(Messages.STAFF_OFFLINE_UNAVAILABLE));
                event.setCancelled(true);
                return;
            }
            MaintenanceConfig maint = engine.getMaintenanceConfig();
            if (maint.isEnabled()) {
                event.setCancelReason(TextComponent.fromLegacyText(maint.getMessage()));
                event.setCancelled(true);
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onLogin(LoginEvent event) {
        PendingConnection conn = event.getConnection();
        if (conn == null) return;
        UUID uuid = conn.getUniqueId();
        String name = conn.getName();

        if (!conn.isOnlineMode()) {
            return;
        }

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
        if (res.isIdentityMismatch()) {
            event.setCancelReason(TextComponent.fromLegacyText(Messages.AUTH_FAILED));
            event.setCancelled(true);
            return;
        }
        if (res.isVerifiedStaff()) {
            if (res.getStaffEntry().isBypassFull() || res.getStaffEntry().isBypassMaintenance()) {
                event.setCancelled(false);
            }
            return;
        }

        MaintenanceConfig maint = engine.getMaintenanceConfig();
        if (maint.isEnabled()) {
            event.setCancelReason(TextComponent.fromLegacyText(maint.getMessage()));
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onServerKick(ServerKickEvent event) {
        ProxiedPlayer player = event.getPlayer();
        if (player == null) return;
        StaffEntry entry = engine.findStaff(player.getUniqueId(), player.getName());
        if (entry != null && entry.isImmune()) {
            if (engine.getModerationInterceptor().shouldSendTargetedAlert(player.getName(), System.currentTimeMillis())) {
                player.sendMessage(TextComponent.fromLegacyText(
                        Messages.PREFIX + "\u00a7eBackend server attempted to kick you (" + TextComponent.toLegacyText(event.getKickReasonComponent()) + ")."));
            }
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onChatOrCommand(ChatEvent event) {
        if (!(event.getSender() instanceof ProxiedPlayer)) return;
        ProxiedPlayer player = (ProxiedPlayer) event.getSender();
        String msg = event.getMessage();

        if (event.isCommand()) {
            if (engine.isVerifiedStaff(player.getUniqueId(), player.getName())) {
                engine.getLocalFiles().appendStaffAction(player.getName(), "proxy", msg);
            }
            ModerationInterceptor.InterceptionDecision decision = engine.getModerationInterceptor()
                    .evaluate(msg, player.getName(), engine.getSnapshot(), engine.isIdentityTrusted());
            if (decision.isBlocked()) {
                event.setCancelled(true);
                player.sendMessage(TextComponent.fromLegacyText(Messages.MODERATION_BLOCKED));
                alertProxyTarget(decision.getTargetName(), decision.getCommandLabel(), player.getName());
            }
        } else {
            if (engine.isVerifiedStaff(player.getUniqueId(), player.getName())
                    && engine.isStaffChatToggled(player.getUniqueId())) {
                event.setCancelled(true);
                broadcastProxyStaffChat(player.getName(), msg);
                return;
            }
            engine.getReportClient().recordChatLine(player.getName(), msg, engine.getSnapshot().getMaxContextLines());
        }
    }

    @EventHandler
    public void onProxyPing(ProxyPingEvent event) {
        MotdConfig motd = engine.getMotdConfig();
        if (!motd.isEnabled()) return;
        ServerPing response = event.getResponse();
        if (response == null) return;
        String translated = ColorCodec.translateSection(motd.currentFrame(System.currentTimeMillis()), true);
        response.setDescriptionComponent(new TextComponent(TextComponent.fromLegacyText(translated)));
        event.setResponse(response);
    }

    private void alertProxyTarget(String targetName, String command, String actor) {
        if (!engine.getModerationInterceptor().shouldSendTargetedAlert(targetName, System.currentTimeMillis())) return;
        ProxiedPlayer target = getProxy().getPlayer(targetName);
        if (target != null) {
            target.sendMessage(TextComponent.fromLegacyText(
                    Messages.PREFIX + "\u00a7eBlocked proxy /" + command + " by " + actor + "."));
        }
    }

    private void broadcastProxyStaffChat(String sender, String msg) {
        String formatted = Messages.SC_PREFIX + sender + ": \u00a7f" + msg;
        getLogger().info("[TH StaffChat] " + sender + ": " + msg);
        for (ProxiedPlayer p : getProxy().getPlayers()) {
            if (engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                p.sendMessage(TextComponent.fromLegacyText(formatted));
            }
        }
    }

    public TreeHostCoreEngine getCoreEngine() {
        return engine;
    }

    private final class ProxyStaffChatCommand extends Command {
        ProxyStaffChatCommand(String name, String... aliases) { super(name, null, aliases); }

        @Override
        public void execute(CommandSender sender, String[] args) {
            if (sender instanceof ProxiedPlayer) {
                ProxiedPlayer p = (ProxiedPlayer) sender;
                if (!engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                    p.sendMessage(TextComponent.fromLegacyText(Messages.VANILLA_UNKNOWN_COMMAND));
                    return;
                }
                if (args.length == 0) {
                    boolean next = engine.toggleStaffChat(p.getUniqueId());
                    p.sendMessage(TextComponent.fromLegacyText(
                            Messages.PREFIX + (next ? "\u00a7aProxy staff chat ON." : "\u00a7eProxy staff chat OFF.")));
                    return;
                }
            }
            if (args.length == 0) {
                sender.sendMessage(TextComponent.fromLegacyText(Messages.PREFIX + "\u00a7cUsage: /sc <message>"));
                return;
            }
            broadcastProxyStaffChat(sender.getName(), join(args, 0));
        }
    }

    private final class ProxyInfoCommand extends Command {
        ProxyInfoCommand(String name) { super(name); }

        @Override
        public void execute(CommandSender sender, String[] args) {
            if (sender instanceof ProxiedPlayer) {
                ProxiedPlayer p = (ProxiedPlayer) sender;
                if (!engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                    p.sendMessage(TextComponent.fromLegacyText(Messages.VANILLA_UNKNOWN_COMMAND));
                    return;
                }
            }
            sender.sendMessage(TextComponent.fromLegacyText(Messages.PREFIX + "\u00a7e" + engine.getSyncSummaryLine()));
        }
    }

    private final class ProxyReportCommand extends Command {
        ProxyReportCommand(String name) { super(name); }

        @Override
        public void execute(final CommandSender sender, final String[] args) {
            if (!(sender instanceof ProxiedPlayer)) return;
            final ProxiedPlayer reporter = (ProxiedPlayer) sender;
            if (args.length < 2) {
                reporter.sendMessage(TextComponent.fromLegacyText(
                        Messages.PREFIX + "\u00a7eUsage: /report <player> <tos|harassment|threats|inappropriate|spam|cheating|other> [note]"));
                return;
            }
            final String accused = args[0];
            final ReportReason reason = ReportReason.fromKey(args[1].toLowerCase(Locale.ROOT));
            final String note = args.length > 2 ? join(args, 2) : "";
            final ProxiedPlayer accusedPlayer = getProxy().getPlayer(accused);
            final String accusedUuid = accusedPlayer != null ? accusedPlayer.getUniqueId().toString() : "";
            final String serverName = reporter.getServer() != null ? reporter.getServer().getInfo().getName() : "proxy";
            final String token = engine.getEffectiveReportToken();
            final String reportUrl = engine.getEffectiveReportUrl();
            final RosterSnapshot snap = engine.getSnapshot();

            engine.submitAsync(new Runnable() {
                @Override
                public void run() {
                    ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReport(
                            snap, reportUrl, token,
                            reporter.getName(), reporter.getUniqueId().toString(),
                            accused, accusedUuid, reason, note, serverName);
                    reporter.sendMessage(TextComponent.fromLegacyText(Messages.PREFIX + (res.isOk()
                            ? "\u00a7aReport submitted (" + res.getNumber() + ")."
                            : "\u00a7cReport failed: " + res.getError())));
                }
            });
        }
    }

    private final class ProxyReportReplyCommand extends Command {
        ProxyReportReplyCommand(String name) { super(name); }

        @Override
        public void execute(CommandSender sender, String[] args) {
            if (!(sender instanceof ProxiedPlayer) || args.length < 2) return;
            final ProxiedPlayer p = (ProxiedPlayer) sender;
            final String num = args[0];
            final String msg = join(args, 1);
            final String token = engine.getEffectiveReportToken();
            final RosterSnapshot snap = engine.getSnapshot();
            engine.submitAsync(new Runnable() {
                @Override
                public void run() {
                    ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReply(
                            snap, snap.getRespondEndpoint(), token, num, p.getName(), "", msg);
                    p.sendMessage(TextComponent.fromLegacyText(Messages.PREFIX + (res.isOk()
                            ? "\u00a7aReply recorded for " + res.getNumber()
                            : "\u00a7cReply failed: " + res.getError())));
                }
            });
        }
    }

    private static String join(String[] args, int start) {
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < args.length; i++) {
            if (i > start) sb.append(' ');
            sb.append(args[i]);
        }
        return sb.toString();
    }
}
