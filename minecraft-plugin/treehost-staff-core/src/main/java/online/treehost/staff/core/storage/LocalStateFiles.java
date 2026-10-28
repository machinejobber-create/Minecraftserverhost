package online.treehost.staff.core.storage;

import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.FounderTier;
import online.treehost.staff.core.model.MaintenanceConfig;
import online.treehost.staff.core.model.MotdConfig;
import online.treehost.staff.core.model.Role;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Reads and persists all website-managed local files under plugins/TreeHostStaff/ (or mods/TreeHostStaff/):
 * - staff.txt, creators.txt, founders.txt, motd.txt, maintenance.txt
 * - granted-ops.txt, staff-actions.log, nicks.txt, prefs-out.txt
 */
public class LocalStateFiles {

    private static final Set<String> SUPPORTED_PREF_KEYS = Collections.unmodifiableSet(
            new HashSet<String>(Arrays.asList("announce", "badge", "autoOp", "glow", "hideName", "tabTag"))
    );

    public static final class ParsedLocalStaff {
        public final boolean present;
        public final boolean proxyTrusted;
        public final String packUrl;
        public final String packSha1;
        public final String reportUrl;
        public final String reportToken;
        public final Map<String, Role> listedRoles = new LinkedHashMap<String, Role>();
        public final Map<String, String> canonicalNames = new LinkedHashMap<String, String>();
        public final Set<String> ops = new HashSet<String>();
        public final Set<String> quiet = new HashSet<String>();
        public final Set<String> noBadge = new HashSet<String>();
        public final Set<String> noGlow = new HashSet<String>();
        public final Set<String> hideName = new HashSet<String>();
        public final Set<String> noTabTag = new HashSet<String>();
        public final Set<String> ownerGlowStaffOnly = new HashSet<String>();
        public final Map<String, String> aliases = new HashMap<String, String>();

        public ParsedLocalStaff(boolean present,
                                boolean proxyTrusted,
                                String packUrl,
                                String packSha1,
                                String reportUrl,
                                String reportToken) {
            this.present = present;
            this.proxyTrusted = proxyTrusted;
            this.packUrl = packUrl;
            this.packSha1 = packSha1;
            this.reportUrl = reportUrl;
            this.reportToken = reportToken;
        }
    }

    private final File dataFolder;
    private final Set<String> grantedOps = Collections.newSetFromMap(new ConcurrentHashMap<String, Boolean>());
    private final Map<String, String> nicks = new ConcurrentHashMap<String, String>();

    public LocalStateFiles(File dataFolder) {
        this.dataFolder = dataFolder;
        if (this.dataFolder != null && !this.dataFolder.exists()) {
            this.dataFolder.mkdirs();
        }
        loadGrantedOps();
        loadNicks();
    }

    public File getDataFolder() {
        return dataFolder;
    }

    public File getCacheFile() {
        return new File(dataFolder, "staff-cache.json");
    }

    public ParsedLocalStaff readLocalStaffTxt() {
        File file = new File(dataFolder, "staff.txt");
        if (!file.isFile()) {
            return new ParsedLocalStaff(false, false, "", "", "", "");
        }
        boolean trustProxy = false;
        String packUrl = "";
        String packHash = "";
        String reportUrl = "";
        String reportToken = "";
        List<String> lines = readLinesUtf8(file);
        ParsedLocalStaff out = new ParsedLocalStaff(true, false, "", "", "", "");

        for (String raw : lines) {
            String line = raw.trim();
            if (line.isEmpty()) continue;
            if (line.equalsIgnoreCase("#trust=proxy")) {
                trustProxy = true;
            } else if (line.startsWith("#packurl=")) {
                packUrl = line.substring(9).trim();
            } else if (line.startsWith("#packhash=")) {
                packHash = line.substring(10).trim();
            } else if (line.startsWith("#reports=")) {
                reportUrl = line.substring(9).trim();
            } else if (line.startsWith("#reporttoken=")) {
                reportToken = line.substring(13).trim();
            } else if (line.startsWith("#op=")) {
                out.ops.add(line.substring(4).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#quiet=")) {
                out.quiet.add(line.substring(7).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#nobadge=")) {
                out.noBadge.add(line.substring(9).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#noglow=")) {
                out.noGlow.add(line.substring(8).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#hidename=")) {
                out.hideName.add(line.substring(10).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#notabtag=")) {
                out.noTabTag.add(line.substring(10).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#ownerglow=staff=")) {
                out.ownerGlowStaffOnly.add(line.substring(17).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#alias=")) {
                String[] parts = line.substring(7).split("=", 2);
                if (parts.length == 2) {
                    out.aliases.put(parts[0].trim().toLowerCase(Locale.ROOT), parts[1].trim());
                }
            } else if (!line.startsWith("#") && line.contains("|")) {
                String[] parts = line.split("\\|", 2);
                String name = parts[0].trim();
                if (name.matches("[A-Za-z0-9_]{3,16}")) {
                    String lower = name.toLowerCase(Locale.ROOT);
                    out.canonicalNames.put(lower, name);
                    out.listedRoles.put(lower, Role.fromString(parts.length > 1 ? parts[1].trim() : "Support"));
                }
            }
        }
        ParsedLocalStaff finalized = new ParsedLocalStaff(true, trustProxy, packUrl, packHash, reportUrl, reportToken);
        finalized.listedRoles.putAll(out.listedRoles);
        finalized.canonicalNames.putAll(out.canonicalNames);
        finalized.ops.addAll(out.ops);
        finalized.quiet.addAll(out.quiet);
        finalized.noBadge.addAll(out.noBadge);
        finalized.noGlow.addAll(out.noGlow);
        finalized.hideName.addAll(out.hideName);
        finalized.noTabTag.addAll(out.noTabTag);
        finalized.ownerGlowStaffOnly.addAll(out.ownerGlowStaffOnly);
        finalized.aliases.putAll(out.aliases);
        return finalized;
    }

    /**
     * Merges remote staff-source.json with local staff.txt, creators.txt, and founders.txt overrides.
     */
    public RosterSnapshot mergeWithLocalFiles(RosterSnapshot remote, ParsedLocalStaff local) {
        RosterSnapshot base = remote != null ? remote : RosterSnapshot.empty();
        ParsedLocalStaff staffTxt = local != null ? local : readLocalStaffTxt();

        Map<String, StaffEntry> mergedStaff = new LinkedHashMap<String, StaffEntry>();
        for (StaffEntry remoteEntry : base.getAllStaff()) {
            String lower = remoteEntry.getName().toLowerCase(Locale.ROOT);
            StaffEntry.Builder b = remoteEntry.toBuilder();
            if (staffTxt.present) {
                if (staffTxt.listedRoles.containsKey(lower)) {
                    // Only grant autoOp when staff.txt explicitly includes #op=name (matches website canOp && autoOp)
                    b.autoOp(staffTxt.ops.contains(lower));
                    if (staffTxt.quiet.contains(lower)) b.announceOnJoin(false);
                    if (staffTxt.noBadge.contains(lower)) b.badgeAboveHead(false);
                    if (staffTxt.noGlow.contains(lower)) b.glowOutline(false);
                    if (staffTxt.hideName.contains(lower)) b.hideName(true);
                    if (staffTxt.noTabTag.contains(lower)) b.tabTag(false);
                    if (staffTxt.ownerGlowStaffOnly.contains(lower)) b.glowScope("staff");
                    if (staffTxt.aliases.containsKey(lower)) b.alias(staffTxt.aliases.get(lower));
                }
            }
            mergedStaff.put(lower, b.build());
        }

        if (staffTxt.present) {
            for (Map.Entry<String, Role> entry : staffTxt.listedRoles.entrySet()) {
                String lower = entry.getKey();
                if (!mergedStaff.containsKey(lower)) {
                    String canon = staffTxt.canonicalNames.get(lower);
                    StaffEntry.Builder b = StaffEntry.builder("", canon != null ? canon : lower, entry.getValue());
                    b.autoOp(staffTxt.ops.contains(lower));
                    if (staffTxt.quiet.contains(lower)) b.announceOnJoin(false);
                    if (staffTxt.noBadge.contains(lower)) b.badgeAboveHead(false);
                    if (staffTxt.noGlow.contains(lower)) b.glowOutline(false);
                    if (staffTxt.hideName.contains(lower)) b.hideName(true);
                    if (staffTxt.noTabTag.contains(lower)) b.tabTag(false);
                    if (staffTxt.ownerGlowStaffOnly.contains(lower)) b.glowScope("staff");
                    if (staffTxt.aliases.containsKey(lower)) b.alias(staffTxt.aliases.get(lower));
                    mergedStaff.put(lower, b.build());
                }
            }
        }

        Map<String, CreatorEntry> mergedCreators = new LinkedHashMap<String, CreatorEntry>();
        for (CreatorEntry c : base.getAllCreators()) {
            mergedCreators.put(c.getName().toLowerCase(Locale.ROOT), c);
        }
        for (CreatorEntry c : readCreatorsTxt()) {
            mergedCreators.put(c.getName().toLowerCase(Locale.ROOT), c);
        }

        Map<String, FounderTier> mergedFounders = new LinkedHashMap<String, FounderTier>(base.getAllFounders());
        mergedFounders.putAll(readFoundersTxt());

        String effectiveReportUrl = !staffTxt.reportUrl.isEmpty() ? staffTxt.reportUrl : base.getReportEndpoint();
        String effectivePackUrl = !staffTxt.packUrl.isEmpty() ? staffTxt.packUrl : base.getPackUrl();
        String effectivePackHash = !staffTxt.packSha1.isEmpty() ? staffTxt.packSha1 : base.getPackSha1();

        return new RosterSnapshot(
                base.getSchemaVersion(),
                base.isBypassesEnabled(),
                base.getGeneratedAt(),
                base.getSyncIntervalSeconds(),
                base.isTrustProxyDefault() || staffTxt.proxyTrusted,
                effectiveReportUrl,
                base.getRespondEndpoint(),
                base.getReportCooldownSeconds(),
                base.getMaxContextLines(),
                effectivePackUrl,
                effectivePackHash,
                base.isPackRequired(),
                base.getSecurityThresholds(),
                mergedStaff.values(),
                mergedCreators.values(),
                mergedFounders,
                base.isFallback()
        );
    }

    public List<CreatorEntry> readCreatorsTxt() {
        File file = new File(dataFolder, "creators.txt");
        if (!file.isFile()) return Collections.emptyList();
        Set<String> quiet = new HashSet<String>();
        Set<String> noTag = new HashSet<String>();
        List<String> dataLines = new ArrayList<String>();

        for (String raw : readLinesUtf8(file)) {
            String line = raw.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith("#quiet=")) {
                quiet.add(line.substring(7).trim().toLowerCase(Locale.ROOT));
            } else if (line.startsWith("#notag=")) {
                noTag.add(line.substring(7).trim().toLowerCase(Locale.ROOT));
            } else if (!line.startsWith("#") && line.contains("|")) {
                dataLines.add(line);
            }
        }

        List<CreatorEntry> list = new ArrayList<CreatorEntry>();
        for (String line : dataLines) {
            String[] parts = line.split("\\|", 3);
            String name = parts[0].trim();
            if (!name.matches("[A-Za-z0-9_]{3,16}")) continue;
            String label = parts.length > 1 ? parts[1].trim() : "Creator";
            Set<String> perks = new LinkedHashSet<String>();
            if (parts.length > 2) {
                for (String p : parts[2].split(",")) {
                    if (!p.trim().isEmpty()) perks.add(p.trim().toLowerCase(Locale.ROOT));
                }
            }
            String lower = name.toLowerCase(Locale.ROOT);
            list.add(new CreatorEntry("", name, label, perks, !quiet.contains(lower), !noTag.contains(lower)));
        }
        return list;
    }

    public Map<String, FounderTier> readFoundersTxt() {
        File file = new File(dataFolder, "founders.txt");
        if (!file.isFile()) return Collections.emptyMap();
        Map<String, FounderTier> map = new LinkedHashMap<String, FounderTier>();
        for (String raw : readLinesUtf8(file)) {
            String line = raw.trim();
            if (line.isEmpty() || line.startsWith("#") || !line.contains("|")) continue;
            String[] parts = line.split("\\|", 2);
            String name = parts[0].trim();
            if (!name.matches("[A-Za-z0-9_]{3,16}")) continue;
            FounderTier tier = FounderTier.fromString(parts.length > 1 ? parts[1].trim() : "supporter");
            map.put(name.toLowerCase(Locale.ROOT), tier);
        }
        return map;
    }

    public MotdConfig readMotdTxt() {
        File file = new File(dataFolder, "motd.txt");
        if (!file.isFile()) return MotdConfig.empty();
        List<String> lines = readLinesUtf8(file);
        int interval = 3;
        StringBuilder body = new StringBuilder();
        for (String line : lines) {
            String t = line.trim();
            if (t.startsWith("#interval=")) {
                try {
                    interval = Integer.parseInt(t.substring(10).trim());
                } catch (NumberFormatException ignored) {}
            } else if (!t.startsWith("#")) {
                body.append(line).append('\n');
            }
        }
        String rawBody = body.toString().trim();
        if (rawBody.isEmpty()) return MotdConfig.empty();
        String[] rawFrames = rawBody.split("\\n---\\n");
        List<String> frames = new ArrayList<String>();
        for (String f : rawFrames) {
            String trimmed = f.trim();
            if (!trimmed.isEmpty()) frames.add(trimmed);
        }
        return new MotdConfig(interval, frames);
    }

    public MaintenanceConfig readMaintenanceTxt() {
        File file = new File(dataFolder, "maintenance.txt");
        if (!file.isFile() || file.length() == 0L) {
            return MaintenanceConfig.disabled();
        }
        List<String> lines = readLinesUtf8(file);
        boolean hasMarker = false;
        String msg = MaintenanceConfig.DEFAULT_MESSAGE;
        for (String raw : lines) {
            String t = raw.trim();
            if (t.isEmpty()) continue;
            hasMarker = true;
            if (t.startsWith("#message=")) {
                msg = t.substring(9).trim();
            }
        }
        return hasMarker ? new MaintenanceConfig(true, msg) : MaintenanceConfig.disabled();
    }

    public synchronized void markGrantedOp(String playerName) {
        if (playerName == null || playerName.trim().isEmpty()) return;
        if (grantedOps.add(playerName.trim().toLowerCase(Locale.ROOT))) {
            saveGrantedOps();
        }
    }

    public synchronized boolean wasGrantedByPlugin(String playerName) {
        if (playerName == null) return false;
        return grantedOps.contains(playerName.trim().toLowerCase(Locale.ROOT));
    }

    public synchronized void unmarkGrantedOp(String playerName) {
        if (playerName == null) return;
        if (grantedOps.remove(playerName.trim().toLowerCase(Locale.ROOT))) {
            saveGrantedOps();
        }
    }

    public Set<String> getGrantedOps() {
        return Collections.unmodifiableSet(new HashSet<String>(grantedOps));
    }

    public void setNick(String playerName, String nick) {
        if (playerName == null) return;
        String key = playerName.trim().toLowerCase(Locale.ROOT);
        if (nick == null || nick.trim().isEmpty()) {
            nicks.remove(key);
        } else {
            String clean = nick.trim().replaceAll("[^A-Za-z0-9_]", "");
            if (clean.length() > 16) clean = clean.substring(0, 16);
            if (!clean.isEmpty()) nicks.put(key, clean);
        }
        saveNicks();
    }

    public String getNick(String playerName) {
        if (playerName == null) return null;
        return nicks.get(playerName.trim().toLowerCase(Locale.ROOT));
    }

    public boolean isNicked(String playerName) {
        return getNick(playerName) != null;
    }

    /**
     * Appends "name|key|on/off" to prefs-out.txt using exact keys expected by server.js:
     * announce, badge, autoOp, glow, hideName, tabTag.
     */
    public synchronized void appendPrefOutbox(String playerName, String key, boolean enabled) {
        if (playerName == null || key == null) return;
        String mappedKey = normalizePrefKey(key);
        if (!SUPPORTED_PREF_KEYS.contains(mappedKey)) return;
        appendLine(new File(dataFolder, "prefs-out.txt"),
                playerName.trim() + "|" + mappedKey + "|" + (enabled ? "on" : "off"));
    }

    public static String normalizePrefKey(String key) {
        if (key == null) return "";
        String k = key.trim();
        if ("quiet".equalsIgnoreCase(k) || "announce".equalsIgnoreCase(k)) return "announce";
        if ("nobadge".equalsIgnoreCase(k) || "badge".equalsIgnoreCase(k)) return "badge";
        if ("op".equalsIgnoreCase(k) || "autoOp".equalsIgnoreCase(k)) return "autoOp";
        if ("noglow".equalsIgnoreCase(k) || "glow".equalsIgnoreCase(k)) return "glow";
        if ("hidename".equalsIgnoreCase(k) || "hideName".equalsIgnoreCase(k)) return "hideName";
        if ("notabtag".equalsIgnoreCase(k) || "tabTag".equalsIgnoreCase(k)) return "tabTag";
        return k;
    }

    public synchronized void appendStaffAction(String actorName, String world, String command) {
        String ts = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format(new Date());
        String worldLabel = (world != null && !world.isEmpty()) ? world : "global";
        appendLine(new File(dataFolder, "staff-actions.log"),
                "[" + ts + "] " + actorName + " (" + worldLabel + "): " + command);
    }

    private void loadGrantedOps() {
        File file = new File(dataFolder, "granted-ops.txt");
        if (!file.isFile()) return;
        for (String line : readLinesUtf8(file)) {
            String t = line.trim().toLowerCase(Locale.ROOT);
            if (!t.isEmpty() && !t.startsWith("#")) grantedOps.add(t);
        }
    }

    private synchronized void saveGrantedOps() {
        List<String> sorted = new ArrayList<String>(grantedOps);
        Collections.sort(sorted);
        writeLinesUtf8(new File(dataFolder, "granted-ops.txt"), sorted);
    }

    private void loadNicks() {
        File file = new File(dataFolder, "nicks.txt");
        if (!file.isFile()) return;
        for (String line : readLinesUtf8(file)) {
            String t = line.trim();
            if (t.isEmpty() || t.startsWith("#") || !t.contains("|")) continue;
            String[] p = t.split("\\|", 2);
            if (!p[0].trim().isEmpty() && !p[1].trim().isEmpty()) {
                nicks.put(p[0].trim().toLowerCase(Locale.ROOT), p[1].trim());
            }
        }
    }

    private synchronized void saveNicks() {
        List<String> lines = new ArrayList<String>();
        for (Map.Entry<String, String> e : nicks.entrySet()) {
            lines.add(e.getKey() + "|" + e.getValue());
        }
        Collections.sort(lines);
        writeLinesUtf8(new File(dataFolder, "nicks.txt"), lines);
    }

    private static List<String> readLinesUtf8(File file) {
        List<String> lines = new ArrayList<String>();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                lines.add(line);
            }
        } catch (Exception ignored) {}
        return lines;
    }

    private static void writeLinesUtf8(File file, List<String> lines) {
        try {
            if (file.getParentFile() != null) file.getParentFile().mkdirs();
            StringBuilder sb = new StringBuilder();
            for (String l : lines) sb.append(l).append('\n');
            try (FileOutputStream fos = new FileOutputStream(file)) {
                fos.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {}
    }

    private static void appendLine(File file, String line) {
        try {
            if (file.getParentFile() != null) file.getParentFile().mkdirs();
            try (FileOutputStream fos = new FileOutputStream(file, true)) {
                fos.write((line + "\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {}
    }
}
