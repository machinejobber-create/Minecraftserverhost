package online.treehost.staff.bukkit;

import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.roster.DualIdentityVerifier;
import org.bukkit.Bukkit;
import org.bukkit.command.PluginCommand;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * Unified Bukkit/Paper/Purpur/Folia/Spigot/CraftBukkit entrypoint (1.8 through 26.4+).
 */
public final class TreeHostBukkitPlugin extends JavaPlugin {

    private TreeHostCoreEngine engine;
    private FoliaSchedulerBridge scheduler;
    private BukkitReflectionBridge bridge;
    private BukkitStaffGui gui;
    private BukkitStaffListener listener;

    @Override
    public void onEnable() {
        this.scheduler = new FoliaSchedulerBridge(this);
        this.bridge = new BukkitReflectionBridge();
        bridge.clearSavedTeams();

        boolean proxyTrusted = BukkitProxyTrust.isProxyTrusted(getServer(), getDataFolder());
        String platform = scheduler.isFolia() ? "Folia" : getServer().getName();
        this.engine = new TreeHostCoreEngine(
                platform,
                getServer().getBukkitVersion(),
                getDataFolder(),
                RosterSnapshot.DEFAULT_ROSTER_URL,
                getServer().getOnlineMode(),
                proxyTrusted,
                getLogger()
        );
        this.engine.start();

        this.gui = new BukkitStaffGui(this, engine, scheduler, bridge);
        this.listener = new BukkitStaffListener(this, engine, bridge, gui);
        getServer().getPluginManager().registerEvents(listener, this);

        for (String cmdName : new String[]{"thstaff", "thchat", "sc", "thvanish", "thv", "thnick", "thcreator", "thc", "thinfo", "report", "reportreply"}) {
            PluginCommand cmd = getCommand(cmdName);
            if (cmd != null) {
                cmd.setExecutor(gui);
                cmd.setTabCompleter(gui);
            }
        }

        // 1s: guardStaffIdentity() + air-hover threat check
        scheduler.runGlobalRepeating(new Runnable() {
            @Override
            public void run() {
                long now = System.currentTimeMillis();
                RosterSnapshot snap = engine.getSnapshot();
                for (Player p : Bukkit.getOnlinePlayers()) {
                    DualIdentityVerifier.VerificationResult res = engine.verifyStaff(p.getUniqueId(), p.getName());
                    if (res.isVerifiedStaff()) {
                        StaffEntry entry = res.getStaffEntry();
                        if (entry.getUuidOrNull() != null) {
                            bridge.syncProfileIdentity(p, entry.getUuidOrNull(), entry.getName());
                        }
                    } else {
                        boolean unsupportedAir = !p.isOnGround() && !p.getAllowFlight() && !p.isInsideVehicle();
                        engine.getSecurityMonitor().recordAirState(
                                p.getUniqueId(), false, unsupportedAir, snap.getSecurityThresholds(), now);
                    }
                }
            }
        }, 20L, 20L);

        // 2s: Creator rainbow/platform badge refresh
        scheduler.runGlobalRepeating(new Runnable() {
            @Override
            public void run() {
                long now = System.currentTimeMillis();
                for (Player p : Bukkit.getOnlinePlayers()) {
                    if (engine.verifyCreator(p.getName()).isPresent()) {
                        listener.applyVisualsForPlayer(p, now);
                    }
                }
            }
        }, 40L, 40L);

        // 5s: undoBans() + syncOps()
        scheduler.runGlobalRepeating(new Runnable() {
            @Override
            public void run() {
                syncProxyTrustState();
                undoBansAndSyncOps();
            }
        }, 100L, 100L);

        getLogger().info("[TreeHostStaff] Enabled (" + engine.getSyncSummaryLine() + ")");
    }

    @Override
    public void onDisable() {
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (engine != null && engine.getLocalFiles().wasGrantedByPlugin(p.getName())) {
                if (p.isOp()) p.setOp(false);
                engine.getLocalFiles().unmarkGrantedOp(p.getName());
            }
            if (engine != null && engine.isCreatorFlyActive(p.getUniqueId())) {
                p.setAllowFlight(false);
                p.setFlying(false);
            }
        }
        if (bridge != null) {
            bridge.removeAllOverheadBadges();
            bridge.clearSavedTeams();
        }
        if (engine != null) {
            engine.shutdown();
        }
    }

    private void syncProxyTrustState() {
        boolean trusted = BukkitProxyTrust.isProxyTrusted(getServer(), getDataFolder());
        engine.setEnvironmentTrust(getServer().getOnlineMode(), trusted);
    }

    private void undoBansAndSyncOps() {
        if (!engine.isIdentityTrusted()) return;
        RosterSnapshot snap = engine.getSnapshot();
        for (StaffEntry entry : snap.getAllStaff()) {
            if (entry.isImmune()) {
                bridge.pardonAllBans(entry.getUuidOrNull(), entry.getName(), null);
            }
        }
        for (Player p : Bukkit.getOnlinePlayers()) {
            DualIdentityVerifier.VerificationResult res = engine.verifyStaff(p.getUniqueId(), p.getName());
            if (res.isVerifiedStaff() && res.getStaffEntry().isAutoOp()) {
                if (!p.isOp()) {
                    p.setOp(true);
                    engine.getLocalFiles().markGrantedOp(p.getName());
                }
            } else if (engine.getLocalFiles().wasGrantedByPlugin(p.getName())) {
                if (p.isOp()) p.setOp(false);
                engine.getLocalFiles().unmarkGrantedOp(p.getName());
            }
        }
    }

    public TreeHostCoreEngine getCoreEngine() {
        return engine;
    }
}
