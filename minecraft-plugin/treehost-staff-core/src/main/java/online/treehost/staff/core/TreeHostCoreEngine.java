package online.treehost.staff.core;

import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.FounderTier;
import online.treehost.staff.core.model.MaintenanceConfig;
import online.treehost.staff.core.model.MotdConfig;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.report.ReportClient;
import online.treehost.staff.core.roster.DualIdentityVerifier;
import online.treehost.staff.core.roster.RemoteRosterFetcher;
import online.treehost.staff.core.security.AdaptiveSecurityMonitor;
import online.treehost.staff.core.security.ModerationInterceptor;
import online.treehost.staff.core.storage.LocalStateFiles;
import online.treehost.staff.core.util.JvmCompat;
import online.treehost.staff.core.util.VersionDetector;

import java.io.File;
import java.util.Collections;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Logger;

/**
 * Central platform-independent coordinator for TreeHostStaff across Bukkit/Paper/Folia,
 * BungeeCord/Waterfall, Velocity, Fabric, Forge, NeoForge, and Vanilla servers.
 */
public class TreeHostCoreEngine {

    private final String platformName;
    private final VersionDetector mcVersion;
    private final LocalStateFiles localFiles;
    private final RemoteRosterFetcher remoteFetcher;
    private final AdaptiveSecurityMonitor securityMonitor;
    private final ModerationInterceptor moderationInterceptor;
    private final ReportClient reportClient;
    private final Logger logger;
    private final ExecutorService asyncExecutor;
    private final ScheduledExecutorService scheduler;

    private final AtomicReference<RosterSnapshot> remoteSnapshot =
            new AtomicReference<RosterSnapshot>(RosterSnapshot.empty());
    private final AtomicReference<RosterSnapshot> activeSnapshot =
            new AtomicReference<RosterSnapshot>(RosterSnapshot.empty());
    private final AtomicReference<LocalStateFiles.ParsedLocalStaff> localStaffState =
            new AtomicReference<LocalStateFiles.ParsedLocalStaff>(
                    new LocalStateFiles.ParsedLocalStaff(false, false, "", "", "", ""));
    private final AtomicReference<MotdConfig> motdConfig =
            new AtomicReference<MotdConfig>(MotdConfig.empty());
    private final AtomicReference<MaintenanceConfig> maintenanceConfig =
            new AtomicReference<MaintenanceConfig>(MaintenanceConfig.disabled());

    private final Set<UUID> vanishedPlayers = Collections.newSetFromMap(new ConcurrentHashMap<UUID, Boolean>());
    private final Set<UUID> staffChatToggled = Collections.newSetFromMap(new ConcurrentHashMap<UUID, Boolean>());
    private final Set<UUID> creatorFlyActive = Collections.newSetFromMap(new ConcurrentHashMap<UUID, Boolean>());

    private volatile boolean baseOnlineMode;
    private volatile boolean configProxyTrusted;

    public TreeHostCoreEngine(String platformName,
                              String versionString,
                              File dataFolder,
                              String rosterUrl,
                              boolean baseOnlineMode,
                              boolean configProxyTrusted,
                              Logger logger) {
        this.platformName = platformName != null ? platformName : "Unknown";
        this.mcVersion = VersionDetector.parse(versionString);
        this.localFiles = new LocalStateFiles(dataFolder);
        this.logger = logger != null ? logger : Logger.getLogger("TreeHostStaff");
        this.remoteFetcher = new RemoteRosterFetcher(rosterUrl, localFiles.getCacheFile(), this.logger);
        this.securityMonitor = new AdaptiveSecurityMonitor();
        this.moderationInterceptor = new ModerationInterceptor();
        this.reportClient = new ReportClient();
        this.baseOnlineMode = baseOnlineMode;
        this.configProxyTrusted = configProxyTrusted;
        this.asyncExecutor = JvmCompat.newAsyncExecutor("TreeHostStaff-Async");
        this.scheduler = JvmCompat.newScheduler("TreeHostStaff-Sync");

        RosterSnapshot cached = remoteFetcher.loadCachedIfPresent();
        remoteSnapshot.set(cached);
        reloadLocalFilesOnly();
    }

    public void start() {
        scheduler.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                refreshNow();
            }
        }, 0L, 15L, TimeUnit.SECONDS);

        scheduler.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                securityMonitor.decayAll(getSnapshot().getSecurityThresholds().getDecayPer30s());
            }
        }, 30L, 30L, TimeUnit.SECONDS);
    }

    public synchronized void refreshNow() {
        RosterSnapshot updatedRemote = remoteFetcher.fetchUpdate(remoteSnapshot.get());
        if (updatedRemote != null) {
            remoteSnapshot.set(updatedRemote);
        }
        reloadLocalFilesOnly();
    }

    public void reloadLocalFilesOnly() {
        LocalStateFiles.ParsedLocalStaff parsedStaff = localFiles.readLocalStaffTxt();
        localStaffState.set(parsedStaff);
        activeSnapshot.set(localFiles.mergeWithLocalFiles(remoteSnapshot.get(), parsedStaff));
        motdConfig.set(localFiles.readMotdTxt());
        maintenanceConfig.set(localFiles.readMaintenanceTxt());
    }

    public void setEnvironmentTrust(boolean baseOnlineMode, boolean configProxyTrusted) {
        this.baseOnlineMode = baseOnlineMode;
        this.configProxyTrusted = configProxyTrusted;
    }

    /**
     * Trusted mode gate: true ONLY when server online-mode is true, forwarding trust is verified
     * (Velocity secret / panel #trust=proxy + forwarding), or remote policy enables it with proxy config.
     */
    public boolean isIdentityTrusted() {
        // Proxy/forwarding trust is resolved per-platform (BukkitProxyTrust, Velocity secret,
        // etc.) and passed in via setEnvironmentTrust — staff.txt's #trust=proxy is handled there.
        return baseOnlineMode || configProxyTrusted;
    }

    public DualIdentityVerifier.VerificationResult verifyStaff(UUID uuid, String username) {
        return DualIdentityVerifier.verifyStaff(activeSnapshot.get(), uuid, username, isIdentityTrusted());
    }

    public boolean isVerifiedStaff(UUID uuid, String username) {
        return verifyStaff(uuid, username).isVerifiedStaff();
    }

    public Optional<CreatorEntry> verifyCreator(String username) {
        return DualIdentityVerifier.verifyCreator(activeSnapshot.get(), username, isIdentityTrusted());
    }

    public Optional<FounderTier> verifyFounder(String username) {
        return DualIdentityVerifier.verifyFounder(activeSnapshot.get(), username, isIdentityTrusted());
    }

    public boolean canBypassWhitelist(UUID uuid, String username) {
        DualIdentityVerifier.VerificationResult res = verifyStaff(uuid, username);
        if (res.isVerifiedStaff()) {
            return res.getStaffEntry().isBypassWhitelist();
        }
        Optional<CreatorEntry> creator = verifyCreator(username);
        return creator.isPresent() && creator.get().canBypassWhitelist();
    }

    public boolean canBypassFull(UUID uuid, String username) {
        DualIdentityVerifier.VerificationResult res = verifyStaff(uuid, username);
        if (res.isVerifiedStaff()) {
            return res.getStaffEntry().isBypassFull();
        }
        Optional<CreatorEntry> creator = verifyCreator(username);
        return creator.isPresent() && creator.get().canJoinFull();
    }

    public boolean canBypassMaintenance(UUID uuid, String username) {
        DualIdentityVerifier.VerificationResult res = verifyStaff(uuid, username);
        return res.isVerifiedStaff() && res.getStaffEntry().isBypassMaintenance();
    }

    public String getBadgePrefix(UUID uuid, String username, long nowMillis) {
        if (localFiles.isNicked(username)) {
            return "";
        }
        DualIdentityVerifier.VerificationResult res = verifyStaff(uuid, username);
        if (res.isVerifiedStaff()) {
            return res.getStaffEntry().getRole().formatLegacyBadge();
        }
        Optional<CreatorEntry> creator = verifyCreator(username);
        if (creator.isPresent() && creator.get().isBadgeEnabled()) {
            return online.treehost.staff.core.util.ColorCodec.formatCreatorBadge(creator.get().getLabel(), nowMillis);
        }
        Optional<FounderTier> founder = verifyFounder(username);
        if (founder.isPresent()) {
            return founder.get().getLegacyBadge();
        }
        return "";
    }

    public boolean toggleVanish(UUID uuid) {
        if (uuid == null) return false;
        if (vanishedPlayers.remove(uuid)) return false;
        vanishedPlayers.add(uuid);
        return true;
    }

    public boolean isVanished(UUID uuid) {
        return uuid != null && vanishedPlayers.contains(uuid);
    }

    public void setVanished(UUID uuid, boolean vanished) {
        if (uuid == null) return;
        if (vanished) vanishedPlayers.add(uuid);
        else vanishedPlayers.remove(uuid);
    }

    public boolean toggleStaffChat(UUID uuid) {
        if (uuid == null) return false;
        if (staffChatToggled.remove(uuid)) return false;
        staffChatToggled.add(uuid);
        return true;
    }

    public boolean isStaffChatToggled(UUID uuid) {
        return uuid != null && staffChatToggled.contains(uuid);
    }

    public boolean toggleCreatorFly(UUID uuid) {
        if (uuid == null) return false;
        if (creatorFlyActive.remove(uuid)) return false;
        creatorFlyActive.add(uuid);
        return true;
    }

    public boolean isCreatorFlyActive(UUID uuid) {
        return uuid != null && creatorFlyActive.contains(uuid);
    }

    public String getEffectiveReportToken() {
        return localStaffState.get().reportToken;
    }

    public String getEffectiveReportUrl() {
        String localUrl = localStaffState.get().reportUrl;
        return (localUrl != null && !localUrl.isEmpty()) ? localUrl : activeSnapshot.get().getReportEndpoint();
    }

    public void submitAsync(Runnable task) {
        if (task != null) {
            asyncExecutor.execute(task);
        }
    }

    public void shutdown() {
        scheduler.shutdownNow();
        asyncExecutor.shutdownNow();
        vanishedPlayers.clear();
        staffChatToggled.clear();
        creatorFlyActive.clear();
    }

    public String getPlatformName() { return platformName; }
    public VersionDetector getMcVersion() { return mcVersion; }
    public LocalStateFiles getLocalFiles() { return localFiles; }
    public RemoteRosterFetcher getRemoteFetcher() { return remoteFetcher; }
    public AdaptiveSecurityMonitor getSecurityMonitor() { return securityMonitor; }
    public ModerationInterceptor getModerationInterceptor() { return moderationInterceptor; }
    public ReportClient getReportClient() { return reportClient; }
    public RosterSnapshot getSnapshot() { return activeSnapshot.get(); }
    public MotdConfig getMotdConfig() { return motdConfig.get(); }
    public MaintenanceConfig getMaintenanceConfig() { return maintenanceConfig.get(); }
    public StaffEntry findStaff(UUID uuid, String name) {
        return verifyStaff(uuid, name).getStaffEntry();
    }
    public String getSyncSummaryLine() {
        RosterSnapshot s = activeSnapshot.get();
        return "Platform=" + platformName + " MC=" + mcVersion + " Trusted=" + isIdentityTrusted()
                + " Runtime=" + JvmCompat.runtimeCapability() + " Staff=" + s.getActiveStaffCount()
                + " Creators=" + s.getAllCreators().size() + " Founders=" + s.getAllFounders().size()
                + " Sync=" + remoteFetcher.getLastStatus();
    }
}
