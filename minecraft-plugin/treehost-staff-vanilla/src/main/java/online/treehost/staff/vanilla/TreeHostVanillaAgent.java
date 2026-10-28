package online.treehost.staff.vanilla;

import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.json.JsonCodec;
import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.MaintenanceConfig;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.roster.DualIdentityVerifier;
import online.treehost.staff.core.security.ModerationInterceptor;
import online.treehost.staff.core.util.Messages;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.RandomAccessFile;
import java.lang.instrument.Instrumentation;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Vanilla dedicated server agent (-javaagent:TreeHostStaff.jar) and standalone RCON/log-tailing sidecar
 * (--vanilla-sidecar <serverDir>) synchronizing ops.json, whitelist.json, banned-players.json,
 * maintenance kicks, join bypasses, and command interception across Vanilla 1.8 through 26.4+.
 */
public final class TreeHostVanillaAgent {

    private static final Logger LOGGER = Logger.getLogger("TreeHostStaff-Vanilla");
    private static final Pattern JOIN_LOG = Pattern.compile(
            ":\\s+([A-Za-z0-9_]{3,16})(?:\\[/[^\\]]+\\])?\\s+logged in with entity id");
    private static final Pattern UUID_LOG = Pattern.compile(
            "UUID of player ([A-Za-z0-9_]{3,16}) is ([0-9a-fA-F-]{32,36})");
    private static final Pattern CMD_LOG = Pattern.compile(
            ":\\s+([A-Za-z0-9_]{3,16}) issued server command:\\s*(/.*)$");

    private final File serverDir;
    private final TreeHostCoreEngine engine;
    private final RconClient rconClient;
    private final ScheduledExecutorService loop = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, UUID> seenUuids = new java.util.concurrent.ConcurrentHashMap<String, UUID>();
    private volatile long logPointer = 0L;

    public TreeHostVanillaAgent(File serverDir) {
        this.serverDir = serverDir != null ? serverDir : new File(".");
        Properties props = readServerProperties(this.serverDir);
        boolean onlineMode = !"false".equalsIgnoreCase(props.getProperty("online-mode", "true").trim());
        int rconPort = parseInt(props.getProperty("rcon.port", "25575"), 25575);
        String rconPassword = props.getProperty("rcon.password", "");
        this.rconClient = (rconPassword != null && !rconPassword.isEmpty())
                ? new RconClient("127.0.0.1", rconPort, rconPassword) : null;

        File dataFolder = new File(this.serverDir, "TreeHostStaff");
        this.engine = new TreeHostCoreEngine(
                "Vanilla",
                "26.4",
                dataFolder,
                RosterSnapshot.DEFAULT_ROSTER_URL,
                onlineMode,
                false,
                LOGGER
        );
    }

    public static void premain(String agentArgs, Instrumentation inst) {
        startAttached(agentArgs);
    }

    public static void agentmain(String agentArgs, Instrumentation inst) {
        startAttached(agentArgs);
    }

    public static void main(String[] args) throws Exception {
        File dir = new File(".");
        for (int i = 0; i < args.length; i++) {
            if ("--dir".equals(args[i]) && i + 1 < args.length) {
                dir = new File(args[++i]);
            }
        }
        TreeHostVanillaAgent agent = new TreeHostVanillaAgent(dir);
        agent.start();
        LOGGER.info("[TreeHostStaff] Vanilla sidecar running on " + dir.getAbsolutePath());
        Thread.currentThread().join();
    }

    private static void startAttached(String agentArgs) {
        File dir = (agentArgs != null && !agentArgs.trim().isEmpty()) ? new File(agentArgs.trim()) : new File(".");
        TreeHostVanillaAgent agent = new TreeHostVanillaAgent(dir);
        agent.start();
        Runtime.getRuntime().addShutdownHook(new Thread(new Runnable() {
            @Override
            public void run() {
                agent.stop();
            }
        }, "TreeHostStaff-Vanilla-Shutdown"));
    }

    public void start() {
        engine.start();
        File logFile = new File(new File(serverDir, "logs"), "latest.log");
        if (logFile.isFile()) {
            this.logPointer = logFile.length();
        }

        loop.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                try {
                    enforceJsonFiles();
                    tailLatestLog();
                } catch (Throwable t) {
                    LOGGER.warning("[TreeHostStaff] Vanilla enforcement tick error: " + t.getMessage());
                }
            }
        }, 2L, 2L, TimeUnit.SECONDS);
    }

    public void stop() {
        loop.shutdownNow();
        engine.shutdown();
    }

    /**
     * Reconciles Vanilla banned-players.json, ops.json (tracked via granted-ops.txt),
     * and whitelist.json directly from the verified roster snapshot.
     */
    public synchronized void enforceJsonFiles() {
        if (!engine.isIdentityTrusted()) return;
        RosterSnapshot snap = engine.getSnapshot();

        reconcileBannedPlayersJson(snap);
        reconcileOpsJson(snap);
        reconcileWhitelistJson(snap);
    }

    private void reconcileBannedPlayersJson(RosterSnapshot snap) {
        File file = new File(serverDir, "banned-players.json");
        if (!file.isFile()) return;
        List<Object> entries = readJsonArray(file);
        if (entries.isEmpty()) return;

        boolean changed = false;
        List<Object> kept = new ArrayList<Object>();
        for (Object item : entries) {
            if (!(item instanceof Map)) {
                kept.add(item);
                continue;
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) item;
            String name = JsonCodec.asString(m, "name", "");
            UUID uuid = StaffEntry.parseUuidOrNull(JsonCodec.asString(m, "uuid", ""));
            DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, name);
            if (res.isVerifiedStaff() && res.getStaffEntry().isImmune()) {
                changed = true;
                sendRconQuietly("pardon " + name);
                continue;
            }
            kept.add(item);
        }
        if (changed) {
            writeJsonArray(file, kept);
        }
    }

    private void reconcileOpsJson(RosterSnapshot snap) {
        File file = new File(serverDir, "ops.json");
        List<Object> entries = file.isFile() ? readJsonArray(file) : new ArrayList<Object>();
        Map<String, Map<String, Object>> byName = new LinkedHashMap<String, Map<String, Object>>();
        for (Object item : entries) {
            if (item instanceof Map) {
                @SuppressWarnings("unchecked")
                Map<String, Object> m = (Map<String, Object>) item;
                String name = JsonCodec.asString(m, "name", "").toLowerCase(Locale.ROOT);
                if (!name.isEmpty()) byName.put(name, m);
            }
        }

        boolean changed = false;
        for (StaffEntry staff : snap.getAllStaff()) {
            String lower = staff.getName().toLowerCase(Locale.ROOT);
            if (staff.isAutoOp() && snap.isBypassesEnabled()) {
                if (!byName.containsKey(lower) && staff.getUuidOrNull() != null) {
                    Map<String, Object> opEntry = new LinkedHashMap<String, Object>();
                    opEntry.put("uuid", staff.getUuidOrNull().toString());
                    opEntry.put("name", staff.getName());
                    opEntry.put("level", Integer.valueOf(4));
                    opEntry.put("bypassesPlayerLimit", Boolean.TRUE);
                    byName.put(lower, opEntry);
                    engine.getLocalFiles().markGrantedOp(staff.getName());
                    sendRconQuietly("op " + staff.getName());
                    changed = true;
                }
            } else if (engine.getLocalFiles().wasGrantedByPlugin(staff.getName())) {
                if (byName.remove(lower) != null) {
                    changed = true;
                }
                engine.getLocalFiles().unmarkGrantedOp(staff.getName());
                sendRconQuietly("deop " + staff.getName());
            }
        }
        if (changed) {
            writeJsonArray(file, new ArrayList<Object>(byName.values()));
        }
    }

    private void reconcileWhitelistJson(RosterSnapshot snap) {
        File file = new File(serverDir, "whitelist.json");
        if (!file.isFile()) return;
        List<Object> entries = readJsonArray(file);
        Map<String, Map<String, Object>> byName = new LinkedHashMap<String, Map<String, Object>>();
        for (Object item : entries) {
            if (item instanceof Map) {
                @SuppressWarnings("unchecked")
                Map<String, Object> m = (Map<String, Object>) item;
                String n = JsonCodec.asString(m, "name", "").toLowerCase(Locale.ROOT);
                if (!n.isEmpty()) byName.put(n, m);
            }
        }

        boolean changed = false;
        for (StaffEntry staff : snap.getAllStaff()) {
            if (staff.isBypassWhitelist() && snap.isBypassesEnabled() && staff.getUuidOrNull() != null) {
                String lower = staff.getName().toLowerCase(Locale.ROOT);
                if (!byName.containsKey(lower)) {
                    Map<String, Object> wl = new LinkedHashMap<String, Object>();
                    wl.put("uuid", staff.getUuidOrNull().toString());
                    wl.put("name", staff.getName());
                    byName.put(lower, wl);
                    changed = true;
                }
            }
        }
        for (CreatorEntry creator : snap.getAllCreators()) {
            Optional<UUID> cid = Optional.ofNullable(StaffEntry.parseUuidOrNull(creator.getNormalizedUuid()));
            if (creator.canBypassWhitelist() && cid.isPresent()) {
                String lower = creator.getName().toLowerCase(Locale.ROOT);
                if (!byName.containsKey(lower)) {
                    Map<String, Object> wl = new LinkedHashMap<String, Object>();
                    wl.put("uuid", cid.get().toString());
                    wl.put("name", creator.getName());
                    byName.put(lower, wl);
                    changed = true;
                }
            }
        }
        if (changed) {
            writeJsonArray(file, new ArrayList<Object>(byName.values()));
            sendRconQuietly("whitelist reload");
        }
    }

    private void tailLatestLog() {
        File logFile = new File(new File(serverDir, "logs"), "latest.log");
        if (!logFile.isFile()) return;
        long len = logFile.length();
        if (len < logPointer) logPointer = 0L;
        if (len == logPointer) return;

        try (RandomAccessFile raf = new RandomAccessFile(logFile, "r")) {
            raf.seek(logPointer);
            String line;
            while ((line = raf.readLine()) != null) {
                processLogLine(new String(line.getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8));
            }
            logPointer = raf.getFilePointer();
        } catch (Throwable ignored) {}
    }

    void processLogLine(String line) {
        if (line == null || line.isEmpty()) return;

        Matcher uuidM = UUID_LOG.matcher(line);
        if (uuidM.find()) {
            UUID parsed = StaffEntry.parseUuidOrNull(uuidM.group(2));
            if (parsed != null) {
                seenUuids.put(uuidM.group(1).toLowerCase(Locale.ROOT), parsed);
            }
            return;
        }

        Matcher joinM = JOIN_LOG.matcher(line);
        if (joinM.find()) {
            String playerName = joinM.group(1);
            UUID uuid = seenUuids.get(playerName.toLowerCase(Locale.ROOT));
            if (!engine.isIdentityTrusted()) {
                StaffEntry candidate = engine.getSnapshot().findByName(playerName);
                if (candidate != null && candidate.getRole().hasStaffPowers()) {
                    sendRconQuietly("kick " + playerName + " " + Messages.STAFF_OFFLINE_UNAVAILABLE);
                    return;
                }
            }
            DualIdentityVerifier.VerificationResult res = engine.verifyStaff(uuid, playerName);
            if (res.isIdentityMismatch()) {
                sendRconQuietly("kick " + playerName + " " + Messages.AUTH_FAILED);
                return;
            }
            MaintenanceConfig maint = engine.getMaintenanceConfig();
            if (maint.isEnabled() && !res.isVerifiedStaff()) {
                sendRconQuietly("kick " + playerName + " " + maint.getMessage());
            }
            return;
        }

        Matcher cmdM = CMD_LOG.matcher(line);
        if (cmdM.find()) {
            String actor = cmdM.group(1);
            String rawCmd = cmdM.group(2);
            UUID uuid = seenUuids.get(actor.toLowerCase(Locale.ROOT));
            if (engine.isVerifiedStaff(uuid, actor)) {
                engine.getLocalFiles().appendStaffAction(actor, "vanilla", rawCmd);
            }
            ModerationInterceptor.InterceptionDecision dec = engine.getModerationInterceptor()
                    .evaluate(rawCmd, actor, engine.getSnapshot(), engine.isIdentityTrusted());
            if (dec.isBlocked() && dec.getKind() == ModerationInterceptor.InterceptionKind.MODERATION_COMMAND) {
                sendRconQuietly("pardon " + dec.getTargetName());
            }
        }
    }

    public TreeHostCoreEngine getCoreEngine() {
        return engine;
    }

    private void sendRconQuietly(String command) {
        if (rconClient == null) return;
        try {
            rconClient.execute(command);
        } catch (Throwable ignored) {}
    }

    private static List<Object> readJsonArray(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] data = new byte[(int) file.length()];
            int read = 0;
            while (read < data.length) {
                int r = fis.read(data, read, data.length - read);
                if (r < 0) break;
                read += r;
            }
            Object parsed = JsonCodec.parse(new String(data, 0, read, StandardCharsets.UTF_8));
            if (parsed instanceof List) {
                @SuppressWarnings("unchecked")
                List<Object> list = (List<Object>) parsed;
                return list;
            }
        } catch (Throwable ignored) {}
        return new ArrayList<Object>();
    }

    private static void writeJsonArray(File file, List<Object> list) {
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(JsonCodec.stringifyPretty(list).getBytes(StandardCharsets.UTF_8));
        } catch (Throwable ignored) {}
    }

    private static Properties readServerProperties(File dir) {
        Properties p = new Properties();
        File f = new File(dir, "server.properties");
        if (!f.isFile()) return p;
        try (InputStreamReader r = new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8)) {
            p.load(r);
        } catch (Throwable ignored) {}
        return p;
    }

    private static int parseInt(String val, int def) {
        try { return Integer.parseInt(val.trim()); } catch (Throwable ignored) { return def; }
    }
}
