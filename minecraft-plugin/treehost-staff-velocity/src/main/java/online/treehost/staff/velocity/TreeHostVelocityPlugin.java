package online.treehost.staff.velocity;

import com.google.inject.Inject;
import com.velocitypowered.api.command.CommandSource;
import com.velocitypowered.api.command.SimpleCommand;
import com.velocitypowered.api.event.PostOrder;
import com.velocitypowered.api.event.ResultedEvent;
import com.velocitypowered.api.event.Subscribe;
import com.velocitypowered.api.event.command.CommandExecuteEvent;
import com.velocitypowered.api.event.connection.LoginEvent;
import com.velocitypowered.api.event.connection.PreLoginEvent;
import com.velocitypowered.api.event.player.PlayerChatEvent;
import com.velocitypowered.api.event.proxy.ProxyInitializeEvent;
import com.velocitypowered.api.event.proxy.ProxyPingEvent;
import com.velocitypowered.api.event.proxy.ProxyShutdownEvent;
import com.velocitypowered.api.plugin.Plugin;
import com.velocitypowered.api.plugin.annotation.DataDirectory;
import com.velocitypowered.api.proxy.Player;
import com.velocitypowered.api.proxy.ProxyServer;
import com.velocitypowered.api.proxy.server.ServerPing;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.serializer.legacy.LegacyComponentSerializer;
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
import org.slf4j.Logger;

import java.nio.file.Path;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/**
 * Velocity 3.x proxy entrypoint and listener for TreeHostStaff.
 */
@Plugin(
        id = "treehoststaff",
        name = "TreeHostStaff",
        version = "2.0.0",
        description = "Tree Host multi-platform proxy protection, MOTD, maintenance, and staff chat",
        authors = {"plex4r"}
)
public final class TreeHostVelocityPlugin {

    private final ProxyServer proxy;
    private final Logger slf4jLogger;
    private final Path dataDirectory;
    private TreeHostCoreEngine engine;

    @Inject
    public TreeHostVelocityPlugin(ProxyServer proxy, Logger logger, @DataDirectory Path dataDirectory) {
        this.proxy = proxy;
        this.slf4jLogger = logger;
        this.dataDirectory = dataDirectory;
    }

    @Subscribe
    public void onProxyInit(ProxyInitializeEvent event) {
        boolean onlineMode = proxy.getConfiguration().isOnlineMode();
        this.engine = new TreeHostCoreEngine(
                "Velocity",
                proxy.getVersion().getVersion(),
                dataDirectory.toFile(),
                RosterSnapshot.DEFAULT_ROSTER_URL,
                onlineMode,
                false,
                java.util.logging.Logger.getLogger("TreeHostStaff")
        );
        this.engine.start();

        proxy.getCommandManager().register(
                proxy.getCommandManager().metaBuilder("sc").aliases("thchat").plugin(this).build(),
                new VelocityStaffChatCommand());
        proxy.getCommandManager().register(
                proxy.getCommandManager().metaBuilder("thinfo").plugin(this).build(),
                new VelocityInfoCommand());
        proxy.getCommandManager().register(
                proxy.getCommandManager().metaBuilder("report").plugin(this).build(),
                new VelocityReportCommand());
        proxy.getCommandManager().register(
                proxy.getCommandManager().metaBuilder("reportreply").plugin(this).build(),
                new VelocityReportReplyCommand());

        slf4jLogger.info("[TreeHostStaff] Velocity proxy module enabled ({})", engine.getSyncSummaryLine());
    }

    @Subscribe
    public void onProxyShutdown(ProxyShutdownEvent event) {
        if (engine != null) {
            engine.shutdown();
        }
    }

    @Subscribe(order = PostOrder.LAST)
    public void onPreLogin(PreLoginEvent event) {
        String name = event.getUsername();
        if (!proxy.getConfiguration().isOnlineMode()) {
            StaffEntry candidate = engine.getSnapshot().findByName(name);
            if (candidate != null && candidate.getRole().hasStaffPowers()) {
                event.setResult(PreLoginEvent.PreLoginComponentResult.denied(legacy(Messages.STAFF_OFFLINE_UNAVAILABLE)));
                return;
            }
            MaintenanceConfig maint = engine.getMaintenanceConfig();
            if (maint.isEnabled()) {
                event.setResult(PreLoginEvent.PreLoginComponentResult.denied(Component.text(maint.getMessage())));
            }
        }
    }

    @Subscribe(order = PostOrder.LAST)
    public void onLogin(LoginEvent event) {
        Player p = event.getPlayer();
        if (!proxy.getConfiguration().isOnlineMode()) return;

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(p.getUniqueId(), p.getUsername());
        if (res.isIdentityMismatch()) {
            event.setResult(ResultedEvent.ComponentResult.denied(legacy(Messages.AUTH_FAILED)));
            return;
        }
        if (res.isVerifiedStaff()) {
            if (res.getStaffEntry().isBypassFull() || res.getStaffEntry().isBypassMaintenance()) {
                event.setResult(ResultedEvent.ComponentResult.allowed());
            }
            return;
        }

        MaintenanceConfig maint = engine.getMaintenanceConfig();
        if (maint.isEnabled()) {
            event.setResult(ResultedEvent.ComponentResult.denied(Component.text(maint.getMessage())));
        }
    }

    @Subscribe(order = PostOrder.FIRST)
    public void onCommandExecute(CommandExecuteEvent event) {
        String raw = "/" + event.getCommand();
        String actor = (event.getCommandSource() instanceof Player)
                ? ((Player) event.getCommandSource()).getUsername() : "CONSOLE";

        if (event.getCommandSource() instanceof Player) {
            Player p = (Player) event.getCommandSource();
            if (engine.isVerifiedStaff(p.getUniqueId(), p.getUsername())) {
                engine.getLocalFiles().appendStaffAction(p.getUsername(), "velocity", raw);
            }
        }

        ModerationInterceptor.InterceptionDecision decision = engine.getModerationInterceptor()
                .evaluate(raw, actor, engine.getSnapshot(), engine.isIdentityTrusted());
        if (decision.isBlocked()) {
            event.setResult(CommandExecuteEvent.CommandResult.denied());
            event.getCommandSource().sendMessage(legacy(Messages.MODERATION_BLOCKED));
            if (engine.getModerationInterceptor().shouldSendTargetedAlert(decision.getTargetName(), System.currentTimeMillis())) {
                Optional<Player> target = proxy.getPlayer(decision.getTargetName());
                target.ifPresent(player -> player.sendMessage(legacy(
                        Messages.PREFIX + "\u00a7eBlocked proxy /" + decision.getCommandLabel() + " by " + actor + ".")));
            }
        }
    }

    @SuppressWarnings("deprecation")
    @Subscribe
    public void onPlayerChat(PlayerChatEvent event) {
        Player p = event.getPlayer();
        String msg = event.getMessage();
        if (engine.isVerifiedStaff(p.getUniqueId(), p.getUsername()) && engine.isStaffChatToggled(p.getUniqueId())) {
            event.setResult(PlayerChatEvent.ChatResult.denied());
            broadcastStaffChat(p.getUsername(), msg);
            return;
        }
        engine.getReportClient().recordChatLine(p.getUsername(), msg, engine.getSnapshot().getMaxContextLines());
    }

    @Subscribe
    public void onProxyPing(ProxyPingEvent event) {
        MotdConfig motd = engine.getMotdConfig();
        if (!motd.isEnabled()) return;
        String legacyText = ColorCodec.translateSection(motd.currentFrame(System.currentTimeMillis()), true);
        ServerPing ping = event.getPing().asBuilder()
                .description(LegacyComponentSerializer.legacySection().deserialize(legacyText))
                .build();
        event.setPing(ping);
    }

    private void broadcastStaffChat(String senderName, String msg) {
        Component comp = legacy(Messages.SC_PREFIX + senderName + ": \u00a7f" + msg);
        slf4jLogger.info("[TH StaffChat] {}: {}", senderName, msg);
        for (Player p : proxy.getAllPlayers()) {
            if (engine.isVerifiedStaff(p.getUniqueId(), p.getUsername())) {
                p.sendMessage(comp);
            }
        }
    }

    private static Component legacy(String s) {
        return LegacyComponentSerializer.legacySection().deserialize(s);
    }

    private boolean isAuthorizedStaff(CommandSource src) {
        if (!(src instanceof Player)) return true;
        Player p = (Player) src;
        return engine.isVerifiedStaff(p.getUniqueId(), p.getUsername());
    }

    public TreeHostCoreEngine getCoreEngine() {
        return engine;
    }

    private final class VelocityStaffChatCommand implements SimpleCommand {
        @Override
        public void execute(Invocation invocation) {
            CommandSource src = invocation.source();
            if (!isAuthorizedStaff(src)) {
                src.sendMessage(Component.text(Messages.VANILLA_UNKNOWN_COMMAND));
                return;
            }
            String[] args = invocation.arguments();
            if (args.length == 0 && src instanceof Player) {
                boolean next = engine.toggleStaffChat(((Player) src).getUniqueId());
                src.sendMessage(legacy(Messages.PREFIX + (next ? "\u00a7aProxy staff chat ON." : "\u00a7eProxy staff chat OFF.")));
                return;
            }
            if (args.length == 0) {
                src.sendMessage(legacy(Messages.PREFIX + "\u00a7cUsage: /sc <message>"));
                return;
            }
            String name = (src instanceof Player) ? ((Player) src).getUsername() : "CONSOLE";
            broadcastStaffChat(name, String.join(" ", args));
        }
    }

    private final class VelocityInfoCommand implements SimpleCommand {
        @Override
        public void execute(Invocation invocation) {
            CommandSource src = invocation.source();
            if (!isAuthorizedStaff(src)) {
                src.sendMessage(Component.text(Messages.VANILLA_UNKNOWN_COMMAND));
                return;
            }
            src.sendMessage(legacy(Messages.PREFIX + "\u00a7e" + engine.getSyncSummaryLine()));
        }
    }

    private final class VelocityReportCommand implements SimpleCommand {
        @Override
        public void execute(Invocation invocation) {
            if (!(invocation.source() instanceof Player)) return;
            Player reporter = (Player) invocation.source();
            String[] args = invocation.arguments();
            if (args.length < 2) {
                reporter.sendMessage(legacy(Messages.PREFIX + "\u00a7eUsage: /report <player> <tos|harassment|threats|inappropriate|spam|cheating|other> [note]"));
                return;
            }
            String accused = args[0];
            ReportReason reason = ReportReason.fromKey(args[1].toLowerCase(Locale.ROOT));
            String note = args.length > 2 ? String.join(" ", java.util.Arrays.copyOfRange(args, 2, args.length)) : "";
            String accusedUuid = proxy.getPlayer(accused).map(p -> p.getUniqueId().toString()).orElse("");
            String serverName = reporter.getCurrentServer().map(s -> s.getServerInfo().getName()).orElse("velocity");
            String token = engine.getEffectiveReportToken();
            String reportUrl = engine.getEffectiveReportUrl();
            RosterSnapshot snap = engine.getSnapshot();

            engine.submitAsync(() -> {
                ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReport(
                        snap, reportUrl, token,
                        reporter.getUsername(), reporter.getUniqueId().toString(),
                        accused, accusedUuid, reason, note, serverName);
                reporter.sendMessage(legacy(Messages.PREFIX + (res.isOk()
                        ? "\u00a7aReport submitted (" + res.getNumber() + ")."
                        : "\u00a7cReport failed: " + res.getError())));
            });
        }
    }

    private final class VelocityReportReplyCommand implements SimpleCommand {
        @Override
        public void execute(Invocation invocation) {
            if (!(invocation.source() instanceof Player)) return;
            Player p = (Player) invocation.source();
            String[] args = invocation.arguments();
            if (args.length < 2) return;
            String num = args[0];
            String msg = String.join(" ", java.util.Arrays.copyOfRange(args, 1, args.length));
            String token = engine.getEffectiveReportToken();
            RosterSnapshot snap = engine.getSnapshot();
            engine.submitAsync(() -> {
                ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReply(
                        snap, snap.getRespondEndpoint(), token, num, p.getUsername(), "", msg);
                p.sendMessage(legacy(Messages.PREFIX + (res.isOk()
                        ? "\u00a7aReply recorded for " + res.getNumber()
                        : "\u00a7cReply failed: " + res.getError())));
            });
        }
    }
}
