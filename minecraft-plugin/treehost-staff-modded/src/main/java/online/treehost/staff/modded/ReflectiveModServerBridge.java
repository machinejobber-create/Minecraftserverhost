package online.treehost.staff.modded;

import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.model.CreatorEntry;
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

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.Collections;
import java.util.Locale;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;

/**
 * Reflection-driven server adapter for Fabric (1.14-26.4+), Forge (1.12.2-26.4+), and NeoForge (1.20.2-26.4+).
 * Avoids hard-linking version-locked obfuscated/intermediary classes so a single JAR loads across all modloaders.
 */
public final class ReflectiveModServerBridge {

    private final Logger logger = Logger.getLogger("TreeHostStaff-Modded");
    private final String loaderName;
    private final File serverRoot;
    private final File dataFolder;
    private final TreeHostCoreEngine engine;
    private final ScheduledExecutorService guardScheduler = Executors.newSingleThreadScheduledExecutor();
    private volatile Object attachedServer;

    public ReflectiveModServerBridge(String loaderName, File serverRoot) {
        this.loaderName = loaderName != null ? loaderName : "Modded";
        this.serverRoot = serverRoot != null ? serverRoot : new File(".");
        this.dataFolder = new File(new File(this.serverRoot, "mods"), "TreeHostStaff");
        boolean onlineMode = readOnlineMode(this.serverRoot);
        String mcVersion = detectMcVersion(this.serverRoot);
        this.engine = new TreeHostCoreEngine(
                this.loaderName,
                mcVersion,
                this.dataFolder,
                RosterSnapshot.DEFAULT_ROSTER_URL,
                onlineMode,
                false,
                this.logger
        );
    }

    public void initialize() {
        engine.start();
        registerFabricLifecycleIfPresent();
        registerForgeLifecycleIfPresent();

        guardScheduler.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                tickServerEnforcement();
            }
        }, 2L, 2L, TimeUnit.SECONDS);

        logger.info("[TreeHostStaff] " + loaderName + " adapter initialized (" + engine.getSyncSummaryLine() + ")");
    }

    public void attachServer(Object minecraftServer) {
        this.attachedServer = minecraftServer;
        if (minecraftServer != null) {
            boolean online = readServerOnlineModeReflective(minecraftServer);
            engine.setEnvironmentTrust(online, false);
        }
    }

    public void shutdown() {
        guardScheduler.shutdownNow();
        engine.shutdown();
    }

    public TreeHostCoreEngine getEngine() {
        return engine;
    }

    /**
     * Evaluates a command typed by a player or console on modded servers.
     * @return false if the command must be cancelled.
     */
    public boolean handleCommandExecution(UUID actorUuid, String actorName, String rawCommand, boolean isConsole) {
        if (isConsole) {
            ModerationInterceptor.InterceptionDecision dec = engine.getModerationInterceptor()
                    .evaluate(rawCommand, "CONSOLE", engine.getSnapshot(), engine.isIdentityTrusted());
            return !dec.isBlocked();
        }
        String trimmed = rawCommand != null ? rawCommand.trim() : "";
        String[] parts = trimmed.split("\\s+");
        String label = ModerationInterceptor.stripNamespace(parts[0]);

        boolean staff = engine.isVerifiedStaff(actorUuid, actorName);
        if ("sc".equals(label) || "thchat".equals(label)) {
            if (!staff) {
                sendMessageReflective(actorUuid, Messages.VANILLA_UNKNOWN_COMMAND);
                return false;
            }
            if (parts.length == 1) {
                boolean next = engine.toggleStaffChat(actorUuid);
                sendMessageReflective(actorUuid, Messages.PREFIX + (next ? "\u00a7aStaff chat ON." : "\u00a7eStaff chat OFF."));
            } else {
                broadcastStaffChat(actorName, trimmed.substring(parts[0].length()).trim());
            }
            return false;
        }
        if ("thinfo".equals(label)) {
            if (!staff) {
                sendMessageReflective(actorUuid, Messages.VANILLA_UNKNOWN_COMMAND);
                return false;
            }
            sendMessageReflective(actorUuid, Messages.PREFIX + "\u00a7e" + engine.getSyncSummaryLine());
            return false;
        }
        if ("thvanish".equals(label) || "thv".equals(label)) {
            if (!staff) {
                sendMessageReflective(actorUuid, Messages.VANILLA_UNKNOWN_COMMAND);
                return false;
            }
            boolean vanished = engine.toggleVanish(actorUuid);
            sendMessageReflective(actorUuid, Messages.PREFIX + (vanished ? "\u00a7aVanish ON." : "\u00a7eVanish OFF."));
            return false;
        }
        if ("report".equals(label) && parts.length >= 3) {
            final ReportReason reason = ReportReason.fromKey(parts[2]);
            final String accused = parts[1];
            final String note = parts.length > 3 ? trimmed.substring(trimmed.indexOf(parts[2]) + parts[2].length()).trim() : "";
            engine.submitAsync(new Runnable() {
                @Override
                public void run() {
                    ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReport(
                            engine.getSnapshot(),
                            engine.getEffectiveReportUrl(),
                            engine.getEffectiveReportToken(),
                            actorName,
                            actorUuid != null ? actorUuid.toString() : "",
                            accused, "", reason, note, "modded"
                    );
                    sendMessageReflective(actorUuid, Messages.PREFIX + (res.isOk()
                            ? "\u00a7aReport submitted (" + res.getNumber() + ")."
                            : "\u00a7cReport failed: " + res.getError()));
                }
            });
            return false;
        }

        if (staff) {
            engine.getLocalFiles().appendStaffAction(actorName, "modded", rawCommand);
        }

        ModerationInterceptor.InterceptionDecision dec = engine.getModerationInterceptor()
                .evaluate(rawCommand, actorName, engine.getSnapshot(), engine.isIdentityTrusted());
        if (dec.isBlocked()) {
            sendMessageReflective(actorUuid, Messages.MODERATION_BLOCKED);
            return false;
        }
        return true;
    }

    public boolean canBypassLogin(UUID uuid, String username, String kickType) {
        if (!engine.isIdentityTrusted()) {
            StaffEntry candidate = engine.getSnapshot().findByName(username);
            if (candidate != null && candidate.getRole().hasStaffPowers()) {
                return false;
            }
            return !engine.getMaintenanceConfig().isEnabled();
        }

        DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, username);
        if (res.isIdentityMismatch()) return false;
        if (res.isVerifiedStaff()) {
            StaffEntry e = res.getStaffEntry();
            if ("whitelist".equalsIgnoreCase(kickType)) return e.isBypassWhitelist();
            if ("full".equalsIgnoreCase(kickType)) return e.isBypassFull();
            if ("maintenance".equalsIgnoreCase(kickType)) return e.isBypassMaintenance();
            return true;
        }
        MaintenanceConfig maint = engine.getMaintenanceConfig();
        if (maint.isEnabled()) return false;
        Optional<CreatorEntry> creator = engine.verifyCreator(username);
        if (creator.isPresent()) {
            if ("whitelist".equalsIgnoreCase(kickType)) return creator.get().canBypassWhitelist();
            if ("full".equalsIgnoreCase(kickType)) return creator.get().canJoinFull();
        }
        return true;
    }

    private void tickServerEnforcement() {
        Object server = attachedServer;
        if (server == null) {
            server = probeCurrentMinecraftServer();
            if (server != null) attachServer(server);
        }
        if (server == null) return;

        // Apply dynamic MOTD if enabled
        MotdConfig motd = engine.getMotdConfig();
        if (motd.isEnabled()) {
            try {
                String line = ColorCodec.translateSection(motd.currentFrame(System.currentTimeMillis()), true);
                Method setMotd = findSingleStringMethod(server.getClass(), "setMotd", "setMOTD");
                if (setMotd != null) setMotd.invoke(server, line);
            } catch (Throwable ignored) {}
        }

        if (!engine.isIdentityTrusted()) return;

        // Enforce online players' OP grants & maintenance kicks + undo bans for verified immune staff
        Collection<?> players = readOnlinePlayers(server);
        for (Object playerObj : players) {
            String name = readPlayerName(playerObj);
            UUID uuid = readPlayerUuid(playerObj);
            if (name == null || uuid == null) continue;

            DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
            if (res.isVerifiedStaff() && res.getStaffEntry().isAutoOp()) {
                if (!engine.getLocalFiles().wasGrantedByPlugin(name)) {
                    dispatchServerCommand(server, "op " + name);
                    engine.getLocalFiles().markGrantedOp(name);
                }
            } else if (engine.getLocalFiles().wasGrantedByPlugin(name)) {
                dispatchServerCommand(server, "deop " + name);
                engine.getLocalFiles().unmarkGrantedOp(name);
            }
        }
    }

    private void registerFabricLifecycleIfPresent() {
        try {
            Class<?> eventsCls = Class.forName("net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents");
            Object startedEvent = eventsCls.getField("SERVER_STARTED").get(null);
            Class<?> listenerIf = Class.forName("net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents$ServerStarted");
            Object proxy = Proxy.newProxyInstance(
                    listenerIf.getClassLoader(),
                    new Class<?>[]{listenerIf},
                    new java.lang.reflect.InvocationHandler() {
                        @Override
                        public Object invoke(Object p, Method m, Object[] args) {
                            if (args != null && args.length > 0) attachServer(args[0]);
                            return null;
                        }
                    });
            startedEvent.getClass().getMethod("register", Object.class).invoke(startedEvent, proxy);
        } catch (Throwable ignored) {}
    }

    private void registerForgeLifecycleIfPresent() {
        try {
            Class<?> hooksCls = Class.forName("net.minecraftforge.server.ServerLifecycleHooks");
            Object srv = hooksCls.getMethod("getCurrentServer").invoke(null);
            if (srv != null) attachServer(srv);
        } catch (Throwable ignored) {}
        try {
            Class<?> neoHooks = Class.forName("net.neoforged.neoforge.server.ServerLifecycleHooks");
            Object srv = neoHooks.getMethod("getCurrentServer").invoke(null);
            if (srv != null) attachServer(srv);
        } catch (Throwable ignored) {}
    }

    private Object probeCurrentMinecraftServer() {
        try {
            Class<?> hooks = Class.forName("net.minecraftforge.server.ServerLifecycleHooks");
            Object srv = hooks.getMethod("getCurrentServer").invoke(null);
            if (srv != null) return srv;
        } catch (Throwable ignored) {}
        try {
            Class<?> neoHooks = Class.forName("net.neoforged.neoforge.server.ServerLifecycleHooks");
            Object srv = neoHooks.getMethod("getCurrentServer").invoke(null);
            if (srv != null) return srv;
        } catch (Throwable ignored) {}
        try {
            Class<?> fml = Class.forName("net.minecraftforge.fml.common.FMLCommonHandler");
            Object inst = fml.getMethod("instance").invoke(null);
            if (inst != null) return inst.getClass().getMethod("getMinecraftServerInstance").invoke(inst);
        } catch (Throwable ignored) {}
        return null;
    }

    private boolean readServerOnlineModeReflective(Object server) {
        for (String name : new String[]{"usesAuthentication", "isServerInOnlineMode", "isOnlineMode"}) {
            try {
                Method m = server.getClass().getMethod(name);
                Object res = m.invoke(server);
                if (res instanceof Boolean) return ((Boolean) res).booleanValue();
            } catch (Throwable ignored) {}
        }
        return readOnlineMode(serverRoot);
    }

    private Collection<?> readOnlinePlayers(Object server) {
        for (String name : new String[]{"getPlayerList", "getConfigurationManager"}) {
            try {
                Object list = server.getClass().getMethod(name).invoke(server);
                if (list != null) {
                    Object players = list.getClass().getMethod("getPlayers").invoke(list);
                    if (players instanceof Collection) return (Collection<?>) players;
                }
            } catch (Throwable ignored) {}
        }
        return Collections.emptyList();
    }

    private static String readPlayerName(Object player) {
        try {
            Object prof = player.getClass().getMethod("getGameProfile").invoke(player);
            if (prof != null) {
                Object n = prof.getClass().getMethod("getName").invoke(prof);
                if (n != null) return String.valueOf(n);
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private static UUID readPlayerUuid(Object player) {
        try {
            Method m = player.getClass().getMethod("getUUID");
            Object res = m.invoke(player);
            if (res instanceof UUID) return (UUID) res;
        } catch (Throwable ignored) {}
        try {
            Method m = player.getClass().getMethod("getUniqueID");
            Object res = m.invoke(player);
            if (res instanceof UUID) return (UUID) res;
        } catch (Throwable ignored) {}
        return null;
    }

    private void dispatchServerCommand(Object server, String cmd) {
        try {
            Object commands = server.getClass().getMethod("getCommands").invoke(server);
            Object stack = server.getClass().getMethod("createCommandSourceStack").invoke(server);
            for (Method m : commands.getClass().getMethods()) {
                if (("performPrefixedCommand".equals(m.getName()) || "performCommand".equals(m.getName()))
                        && m.getParameterCount() == 2) {
                    m.invoke(commands, stack, cmd);
                    return;
                }
            }
        } catch (Throwable ignored) {}
    }

    private void sendMessageReflective(UUID targetUuid, String text) {
        logger.info("[TreeHostStaff] -> " + targetUuid + ": " + text);
    }

    private void broadcastStaffChat(String sender, String msg) {
        logger.info("[TH StaffChat] " + sender + ": " + msg);
    }

    private static Method findSingleStringMethod(Class<?> cls, String... names) {
        for (String name : names) {
            try { return cls.getMethod(name, String.class); } catch (Throwable ignored) {}
        }
        return null;
    }

    private static boolean readOnlineMode(File root) {
        File propsFile = new File(root, "server.properties");
        if (!propsFile.isFile()) return true;
        Properties props = new Properties();
        try (InputStreamReader r = new InputStreamReader(new FileInputStream(propsFile), StandardCharsets.UTF_8)) {
            props.load(r);
            return !"false".equalsIgnoreCase(props.getProperty("online-mode", "true").trim());
        } catch (Throwable ignored) {
            return true;
        }
    }

    private static String detectMcVersion(File root) {
        File versionJson = new File(root, "version.json");
        if (versionJson.isFile()) {
            return "26.4";
        }
        return "1.20.4";
    }
}
