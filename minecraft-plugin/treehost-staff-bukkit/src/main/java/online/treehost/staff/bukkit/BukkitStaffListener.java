package online.treehost.staff.bukkit;

import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.MaintenanceConfig;
import online.treehost.staff.core.model.MotdConfig;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.roster.DualIdentityVerifier;
import online.treehost.staff.core.security.ModerationInterceptor;
import online.treehost.staff.core.util.ColorCodec;
import online.treehost.staff.core.util.Messages;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.player.AsyncPlayerChatEvent;
import org.bukkit.event.player.AsyncPlayerPreLoginEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerKickEvent;
import org.bukkit.event.player.PlayerLoginEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.event.server.ServerListPingEvent;
import org.bukkit.event.server.TabCompleteEvent;
import org.bukkit.plugin.Plugin;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Core Bukkit/Paper/Folia/Spigot event listener enforcing identity verification,
 * moderation immunity, host stealth, adaptive threat locking, animated MOTD, and maintenance mode.
 */
public class BukkitStaffListener implements Listener {

    private static final Set<String> HIDDEN_COMMANDS = new HashSet<String>(Arrays.asList(
            "thstaff", "staffmenu", "sc", "thchat", "thvanish", "thv", "thnick", "thcreator", "thinfo"
    ));

    private final Plugin plugin;
    private final TreeHostCoreEngine engine;
    private final BukkitReflectionBridge bridge;
    private final BukkitStaffGui gui;

    public BukkitStaffListener(Plugin plugin,
                               TreeHostCoreEngine engine,
                               BukkitReflectionBridge bridge,
                               BukkitStaffGui gui) {
        this.plugin = plugin;
        this.engine = engine;
        this.bridge = bridge;
        this.gui = gui;
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onPreLogin(AsyncPlayerPreLoginEvent event) {
        UUID uuid = event.getUniqueId();
        String name = event.getName();

        if (!engine.isIdentityTrusted()) {
            // Mode B fail-closed if a roster staff name attempts connection on untrusted offline backend
            if (engine.getSnapshot().findByName(name) != null && engine.getSnapshot().findByName(name).getRole().hasStaffPowers()) {
                event.disallow(AsyncPlayerPreLoginEvent.Result.KICK_OTHER, Messages.STAFF_OFFLINE_UNAVAILABLE);
                return;
            }
            MaintenanceConfig maint = engine.getMaintenanceConfig();
            if (maint.isEnabled()) {
                event.disallow(AsyncPlayerPreLoginEvent.Result.KICK_OTHER, maint.getMessage());
            }
            return;
        }

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
        if (res.isIdentityMismatch()) {
            event.disallow(AsyncPlayerPreLoginEvent.Result.KICK_OTHER, Messages.AUTH_FAILED);
            return;
        }
        if (res.isVerifiedStaff()) {
            StaffEntry entry = res.getStaffEntry();
            if (entry.isImmune()) {
                bridge.pardonAllBans(uuid, name, event.getAddress());
            }
            if (entry.isBypassWhitelist() || entry.isBypassFull() || entry.isBypassMaintenance()) {
                if (event.getLoginResult() != AsyncPlayerPreLoginEvent.Result.ALLOWED) {
                    event.allow();
                }
            }
            return;
        }

        MaintenanceConfig maint = engine.getMaintenanceConfig();
        if (maint.isEnabled()) {
            event.disallow(AsyncPlayerPreLoginEvent.Result.KICK_OTHER, maint.getMessage());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onPlayerLogin(PlayerLoginEvent event) {
        Player player = event.getPlayer();
        UUID uuid = player.getUniqueId();
        String name = player.getName();

        if (!engine.isIdentityTrusted()) {
            MaintenanceConfig maint = engine.getMaintenanceConfig();
            if (maint.isEnabled()) {
                event.disallow(PlayerLoginEvent.Result.KICK_OTHER, maint.getMessage());
            }
            return;
        }

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
        if (res.isIdentityMismatch()) {
            event.disallow(PlayerLoginEvent.Result.KICK_OTHER, Messages.AUTH_FAILED);
            return;
        }
        if (res.isVerifiedStaff()) {
            StaffEntry entry = res.getStaffEntry();
            if (entry.isImmune()) {
                bridge.pardonAllBans(uuid, name, event.getAddress());
            }
            PlayerLoginEvent.Result r = event.getResult();
            if ((r == PlayerLoginEvent.Result.KICK_WHITELIST && entry.isBypassWhitelist())
                    || (r == PlayerLoginEvent.Result.KICK_FULL && entry.isBypassFull())
                    || (r != PlayerLoginEvent.Result.ALLOWED && entry.isBypassMaintenance())) {
                event.allow();
            }
            return;
        }

        MaintenanceConfig maint = engine.getMaintenanceConfig();
        if (maint.isEnabled()) {
            event.disallow(PlayerLoginEvent.Result.KICK_OTHER, maint.getMessage());
            return;
        }

        Optional<CreatorEntry> creator = engine.verifyCreator(name);
        if (creator.isPresent()) {
            PlayerLoginEvent.Result r = event.getResult();
            if ((r == PlayerLoginEvent.Result.KICK_WHITELIST && creator.get().canBypassWhitelist())
                    || (r == PlayerLoginEvent.Result.KICK_FULL && creator.get().canJoinFull())) {
                event.allow();
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        UUID uuid = player.getUniqueId();
        String name = player.getName();

        // Hide currently vanished staff from non-staff joining
        boolean viewerIsStaff = engine.isVerifiedStaff(uuid, name);
        if (!viewerIsStaff) {
            for (Player other : Bukkit.getOnlinePlayers()) {
                if (!other.equals(player) && engine.isVanished(other.getUniqueId())) {
                    bridge.hidePlayer(plugin, player, other);
                }
            }
        }

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
        if (res.isVerifiedStaff()) {
            StaffEntry entry = res.getStaffEntry();
            if (entry.isAutoOp() && !player.isOp()) {
                player.setOp(true);
                engine.getLocalFiles().markGrantedOp(name);
            }
            if (entry.isAnnounceOnJoin() && !engine.getLocalFiles().isNicked(name)) {
                event.setJoinMessage(Messages.STAFF_JOIN_NOTICE);
            }
            applyVisualsForPlayer(player, System.currentTimeMillis());
            return;
        }

        Optional<CreatorEntry> creator = engine.verifyCreator(name);
        if (creator.isPresent() && creator.get().isAnnounceEnabled() && !engine.getLocalFiles().isNicked(name)) {
            event.setJoinMessage(Messages.formatCreatorJoin(name, creator.get().getLabel(), System.currentTimeMillis()));
        }
        applyVisualsForPlayer(player, System.currentTimeMillis());
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        String name = player.getName();
        UUID uuid = player.getUniqueId();

        if (engine.getLocalFiles().wasGrantedByPlugin(name)) {
            if (player.isOp()) {
                player.setOp(false);
            }
            engine.getLocalFiles().unmarkGrantedOp(name);
        }
        if (engine.isCreatorFlyActive(uuid)) {
            player.setAllowFlight(false);
            player.setFlying(false);
        }
        engine.setVanished(uuid, false);
        engine.getSecurityMonitor().clearPlayer(uuid);
        bridge.removeOverheadBadge(uuid);
        bridge.setGlowingSafe(player, false);
    }

    @EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
    public void onKick(PlayerKickEvent event) {
        Player target = event.getPlayer();
        StaffEntry entry = engine.findStaff(target.getUniqueId(), target.getName());
        if (entry != null && entry.isImmune()) {
            event.setCancelled(true);
            if (engine.getModerationInterceptor().shouldSendTargetedAlert(target.getName(), System.currentTimeMillis())) {
                bridge.sendHoverNotice(target,
                        Messages.PREFIX + "\u00a7eA kick attempt targeting you was blocked.",
                        "\u00a77Reason attempted: \u00a7f" + event.getReason());
            }
        }
    }

    @EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
    public void onPlayerCommand(PlayerCommandPreprocessEvent event) {
        Player sender = event.getPlayer();
        String raw = event.getMessage();
        String firstToken = raw.trim().split("\\s+")[0];
        String label = ModerationInterceptor.stripNamespace(firstToken);

        boolean senderIsStaff = engine.isVerifiedStaff(sender.getUniqueId(), sender.getName());
        if (!senderIsStaff) {
            // Host stealth on /plugins, /pl, /ver, /version, /about and hidden commands
            if ("plugins".equals(label) || "pl".equals(label)) {
                event.setCancelled(true);
                sender.sendMessage(Messages.VANILLA_NO_PERMISSION);
                return;
            }
            if (("ver".equals(label) || "version".equals(label) || "about".equals(label))
                    && raw.toLowerCase(Locale.ROOT).contains("treehost")) {
                event.setCancelled(true);
                sender.sendMessage("This server is not running that plugin.");
                return;
            }
            if (HIDDEN_COMMANDS.contains(label) || firstToken.toLowerCase(Locale.ROOT).startsWith("/treehost")) {
                event.setCancelled(true);
                sender.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
                return;
            }
            if (engine.getSecurityMonitor().isSecFrozen(sender.getUniqueId())) {
                event.setCancelled(true);
                return;
            }
            RosterSnapshot snap = engine.getSnapshot();
            if (engine.getSecurityMonitor().recordCommand(sender.getUniqueId(), false, snap.getSecurityThresholds(), System.currentTimeMillis())) {
                alertStaffThreat(sender, snap);
            }
        } else {
            engine.getLocalFiles().appendStaffAction(sender.getName(),
                    sender.getWorld() != null ? sender.getWorld().getName() : "world", raw);
            Bukkit.getConsoleSender().sendMessage("[TreeHostAudit] " + sender.getName() + ": " + raw);
        }

        ModerationInterceptor.InterceptionDecision decision = engine.getModerationInterceptor()
                .evaluate(raw, sender.getName(), engine.getSnapshot(), engine.isIdentityTrusted());
        if (decision.isBlocked()) {
            event.setCancelled(true);
            sender.sendMessage(Messages.MODERATION_BLOCKED);
            alertImmuneTarget(decision, sender.getName());
        }
    }

    @EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
    public void onServerCommand(ServerCommandEvent event) {
        String raw = event.getCommand();
        ModerationInterceptor.InterceptionDecision decision = engine.getModerationInterceptor()
                .evaluate(raw, "CONSOLE", engine.getSnapshot(), engine.isIdentityTrusted());
        if (decision.isBlocked()) {
            event.setCancelled(true);
            event.getSender().sendMessage(Messages.MODERATION_BLOCKED);
            alertImmuneTarget(decision, "CONSOLE");
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onTabComplete(TabCompleteEvent event) {
        if (!(event.getSender() instanceof Player)) return;
        Player p = (Player) event.getSender();
        if (engine.isVerifiedStaff(p.getUniqueId(), p.getName())) return;
        Iterator<String> it = event.getCompletions().iterator();
        while (it.hasNext()) {
            String candidate = ModerationInterceptor.stripNamespace(it.next());
            if (HIDDEN_COMMANDS.contains(candidate) || candidate.startsWith("treehost")) {
                it.remove();
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGH, ignoreCancelled = true)
    public void onChat(AsyncPlayerChatEvent event) {
        Player p = event.getPlayer();
        String msg = event.getMessage();

        if (gui.consumePendingReportNote(p, msg)) {
            event.setCancelled(true);
            return;
        }

        boolean isStaff = engine.isVerifiedStaff(p.getUniqueId(), p.getName());
        if (isStaff && engine.isStaffChatToggled(p.getUniqueId())) {
            event.setCancelled(true);
            gui.broadcastStaffChat(p.getName(), msg);
            return;
        }

        RosterSnapshot snap = engine.getSnapshot();
        engine.getReportClient().recordChatLine(p.getName(), msg, snap.getMaxContextLines());

        if (!isStaff) {
            if (engine.getSecurityMonitor().isSecFrozen(p.getUniqueId())) {
                event.setCancelled(true);
                return;
            }
            if (engine.getSecurityMonitor().recordChat(p.getUniqueId(), false, snap.getSecurityThresholds(), System.currentTimeMillis())) {
                alertStaffThreat(p, snap);
            }
        }

        String badge = engine.getBadgePrefix(p.getUniqueId(), p.getName(), System.currentTimeMillis());
        if (!badge.isEmpty()) {
            event.setFormat(badge + event.getFormat());
        }
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onAttack(EntityDamageByEntityEvent event) {
        if (!(event.getDamager() instanceof Player)) return;
        Player attacker = (Player) event.getDamager();
        boolean immune = engine.isVerifiedStaff(attacker.getUniqueId(), attacker.getName());
        RosterSnapshot snap = engine.getSnapshot();
        if (engine.getSecurityMonitor().recordAttack(attacker.getUniqueId(), immune, snap.getSecurityThresholds(), System.currentTimeMillis())) {
            alertStaffThreat(attacker, snap);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
    public void onMove(PlayerMoveEvent event) {
        Player p = event.getPlayer();
        if (engine.isVerifiedStaff(p.getUniqueId(), p.getName())) return;
        if (engine.getSecurityMonitor().isSecFrozen(p.getUniqueId())) {
            if (event.getTo() != null && (event.getFrom().getX() != event.getTo().getX()
                    || event.getFrom().getY() != event.getTo().getY()
                    || event.getFrom().getZ() != event.getTo().getZ())) {
                event.setTo(event.getFrom());
            }
        }
    }

    @EventHandler
    public void onInventoryClick(InventoryClickEvent event) {
        if (!(event.getWhoClicked() instanceof Player)) return;
        String title = event.getView() != null ? event.getView().getTitle() : "";
        if (BukkitStaffGui.MAIN_MENU_TITLE.equals(title)
                || BukkitStaffGui.PREFS_MENU_TITLE.equals(title)
                || BukkitStaffGui.TELEPORT_MENU_TITLE.equals(title)
                || BukkitStaffGui.INV_LIST_MENU_TITLE.equals(title)
                || BukkitStaffGui.REPORT_TARGET_TITLE.equals(title)
                || BukkitStaffGui.REPORT_REASON_TITLE.equals(title)
                || title.startsWith(BukkitStaffGui.INV_COPY_TITLE_PREFIX)) {
            event.setCancelled(true);
            gui.handleInventoryClick((Player) event.getWhoClicked(), title, event.getRawSlot(), event.getCurrentItem());
        }
    }

    @EventHandler
    public void onPing(ServerListPingEvent event) {
        MotdConfig motd = engine.getMotdConfig();
        if (motd.isEnabled()) {
            String frame = motd.currentFrame(System.currentTimeMillis());
            event.setMotd(ColorCodec.translateSection(frame, engine.getMcVersion().supportsHexColors()));
        }
    }

    public void applyVisualsForPlayer(Player player, long nowMillis) {
        if (player == null || !player.isOnline()) return;
        UUID uuid = player.getUniqueId();
        String name = player.getName();
        if (engine.getLocalFiles().isNicked(name) || engine.isVanished(uuid)) {
            bridge.removeOverheadBadge(uuid);
            bridge.setGlowingSafe(player, false);
            return;
        }
        String teamName = "th_" + Integer.toHexString(name.toLowerCase(Locale.ROOT).hashCode());
        if (teamName.length() > 16) teamName = teamName.substring(0, 16);

        DualIdentityVerifier.VerificationResult staffRes = engine.verifyStaff(uuid, name);
        if (staffRes.isVerifiedStaff()) {
            StaffEntry entry = staffRes.getStaffEntry();
            bridge.setGlowingSafe(player, entry.isGlowOutline());
            String prefix = entry.isTabTag() ? entry.getRole().formatLegacyBadge() : "";
            bridge.applyScoreboardBadge(player, prefix, teamName, entry.isHideName());
            if (entry.isBadgeAboveHead()) {
                bridge.updateOverheadBadge(player, entry.getRole().formatLegacyBadge().trim());
            } else {
                bridge.removeOverheadBadge(uuid);
            }
            return;
        }

        String badge = engine.getBadgePrefix(uuid, name, nowMillis);
        if (!badge.isEmpty()) {
            bridge.applyScoreboardBadge(player, badge, teamName, false);
            bridge.updateOverheadBadge(player, badge.trim());
        } else {
            bridge.removeOverheadBadge(uuid);
        }
    }

    private void alertImmuneTarget(ModerationInterceptor.InterceptionDecision decision, String actor) {
        if (engine.getModerationInterceptor().shouldSendTargetedAlert(decision.getTargetName(), System.currentTimeMillis())) {
            Player target = Bukkit.getPlayerExact(decision.getTargetName());
            if (target != null && target.isOnline()) {
                bridge.sendHoverNotice(target,
                        Messages.PREFIX + "\u00a7eBlocked \u00a7f/" + decision.getCommandLabel() + "\u00a7e attempt against you.",
                        "\u00a77Initiated by: \u00a7f" + actor);
            }
        }
    }

    private void alertStaffThreat(Player suspect, RosterSnapshot snap) {
        if (!engine.getSecurityMonitor().shouldAlertStaff(
                suspect.getUniqueId(), snap.getSecurityThresholds().getStaffAlertCooldownSeconds(), System.currentTimeMillis())) {
            return;
        }
        String alert = Messages.PREFIX + "\u00a7cSecurity lock triggered on \u00a7f" + suspect.getName()
                + " \u00a77(Threat=" + engine.getSecurityMonitor().getThreatLevel(suspect.getUniqueId()) + ")";
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                p.sendMessage(alert);
            }
        }
    }
}
