package online.treehost.staff.core.roster;

import online.treehost.staff.core.json.JsonCodec;
import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.FounderTier;
import online.treehost.staff.core.model.Role;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.logging.Logger;

/**
 * Fetches and parses staff-source.json asynchronously using ETag/If-None-Match caching,
 * writing staff-cache.json on every valid refresh for offline resilience.
 */
public class RemoteRosterFetcher {

    private final String rosterUrl;
    private final File cacheFile;
    private final Logger logger;
    private volatile String lastETag;
    private volatile String lastStatus = "Uninitialized";
    private volatile long lastSuccessMillis;

    public RemoteRosterFetcher(String rosterUrl, File cacheFile, Logger logger) {
        // Empty means remote roster sync is off: only the website-written local files are trusted.
        this.rosterUrl = rosterUrl != null ? rosterUrl.trim() : "";
        this.cacheFile = cacheFile;
        this.logger = logger != null ? logger : Logger.getLogger("TreeHostStaff");
    }

    private boolean enabled() {
        return !rosterUrl.isEmpty();
    }

    public RosterSnapshot loadCachedIfPresent() {
        // The cache is only meaningful when remote sync is enabled — a stale staff-cache.json
        // written while a remote roster was configured must not keep granting powers after it's off.
        if (!enabled() || cacheFile == null || !cacheFile.isFile()) {
            return RosterSnapshot.empty();
        }
        try {
            String raw = readFileUtf8(cacheFile);
            RosterSnapshot parsed = parseSnapshot(raw, true);
            lastStatus = "Loaded cached roster (" + parsed.getActiveStaffCount() + " staff)";
            return parsed;
        } catch (Throwable t) {
            lastStatus = "Cache unreadable: " + t.getMessage();
            return RosterSnapshot.empty();
        }
    }

    /**
     * Performs a conditional HTTP GET with If-None-Match.
     * Returns null on 304 Not Modified so callers keep their active in-memory snapshot.
     */
    public RosterSnapshot fetchUpdate(RosterSnapshot current) {
        if (!enabled()) {
            lastStatus = "Remote roster disabled (local files only)";
            return current != null ? current : RosterSnapshot.empty();
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(rosterUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(10000);
            conn.setUseCaches(false);
            conn.setRequestProperty("User-Agent", "TreeHostStaff/2.0");
            conn.setRequestProperty("Accept", "application/json");
            String etag = this.lastETag;
            if (etag != null && !etag.isEmpty()) {
                conn.setRequestProperty("If-None-Match", etag);
            }

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_NOT_MODIFIED) {
                lastSuccessMillis = System.currentTimeMillis();
                lastStatus = "Synced (304 Not Modified)";
                return null;
            }
            if (status < 200 || status >= 300) {
                throw new IOException("HTTP " + status);
            }

            String newEtag = conn.getHeaderField("ETag");
            String body = readStreamUtf8(conn.getInputStream());
            RosterSnapshot parsed = parseSnapshot(body, false);
            if (newEtag != null && !newEtag.trim().isEmpty()) {
                this.lastETag = newEtag.trim();
            }
            saveCacheQuietly(body);
            this.lastSuccessMillis = System.currentTimeMillis();
            this.lastStatus = "Synced (" + parsed.getActiveStaffCount() + " staff, HTTP 200)";
            return parsed;
        } catch (Throwable t) {
            this.lastStatus = "Fallback (" + t.getMessage() + ")";
            logger.warning("[TreeHostStaff] Remote roster sync failed (" + t.getMessage() + "); retaining cached snapshot.");
            return current != null ? current : loadCachedIfPresent();
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    public static RosterSnapshot parseSnapshot(String json, boolean fallback) {
        Map<String, Object> root = JsonCodec.parseObject(json);
        int schemaVersion = JsonCodec.asInt(root, "schemaVersion", 1);
        boolean bypassesEnabled = JsonCodec.asBoolean(root, "bypassesEnabled", true);
        String generatedAt = JsonCodec.asString(root, "generatedAt", "");
        int syncInterval = JsonCodec.asInt(root, "syncIntervalSeconds", 15);
        boolean trustProxyDefault = JsonCodec.asBoolean(root, "trustProxyDefault", false);

        Map<String, Object> reportObj = JsonCodec.asObject(root, "report");
        String reportEndpoint = JsonCodec.asString(reportObj, "endpoint", RosterSnapshot.DEFAULT_REPORT_URL);
        String respondEndpoint = JsonCodec.asString(reportObj, "respondEndpoint", RosterSnapshot.DEFAULT_RESPOND_URL);
        int cooldown = JsonCodec.asInt(reportObj, "cooldownSeconds", 60);
        int maxContext = JsonCodec.asInt(reportObj, "maxContextLines", 10);

        Map<String, Object> packObj = JsonCodec.asObject(root, "resourcePack");
        String packUrl = JsonCodec.asString(packObj, "url", RosterSnapshot.DEFAULT_PACK_URL);
        String packSha1 = JsonCodec.asString(packObj, "sha1", RosterSnapshot.DEFAULT_PACK_HASH);
        boolean packRequired = JsonCodec.asBoolean(packObj, "required", false);

        Map<String, Object> secObj = JsonCodec.asObject(root, "security");
        RosterSnapshot.SecurityThresholds security = new RosterSnapshot.SecurityThresholds(
                JsonCodec.asInt(secObj, "chatSpamMaxPer5s", 6),
                JsonCodec.asInt(secObj, "commandSpamMaxPer5s", 8),
                JsonCodec.asInt(secObj, "combatHitMaxPerSec", 18),
                JsonCodec.asInt(secObj, "midAirHoverSeconds", 5),
                JsonCodec.asInt(secObj, "freezeThreatThreshold", 80),
                JsonCodec.asInt(secObj, "decayPer30s", 10),
                JsonCodec.asInt(secObj, "staffAlertCooldownSeconds", 15)
        );

        List<StaffEntry> staffList = new ArrayList<StaffEntry>();
        for (Object item : JsonCodec.asList(root, "staff")) {
            if (!(item instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) item;
            String uuid = JsonCodec.asString(m, "uuid", "");
            String name = JsonCodec.asString(m, "name", JsonCodec.asString(m, "username", ""));
            Role role = Role.fromString(JsonCodec.asString(m, "role", "marketing"));
            StaffEntry.Builder b = StaffEntry.builder(uuid, name, role);
            if (m.containsKey("autoOp")) b.autoOp(JsonCodec.asBoolean(m, "autoOp", role.isDefaultOp()));
            if (m.containsKey("immune")) b.immune(JsonCodec.asBoolean(m, "immune", role.isImmune()));
            if (m.containsKey("bypassWhitelist")) b.bypassWhitelist(JsonCodec.asBoolean(m, "bypassWhitelist", role.isBypassAllowed()));
            if (m.containsKey("bypassFull")) b.bypassFull(JsonCodec.asBoolean(m, "bypassFull", role.isBypassAllowed()));
            if (m.containsKey("bypassMaintenance")) b.bypassMaintenance(JsonCodec.asBoolean(m, "bypassMaintenance", role.isBypassAllowed()));
            if (m.containsKey("announceOnJoin")) b.announceOnJoin(JsonCodec.asBoolean(m, "announceOnJoin", true));
            if (m.containsKey("badgeAboveHead")) b.badgeAboveHead(JsonCodec.asBoolean(m, "badgeAboveHead", true));
            if (m.containsKey("tabTag")) b.tabTag(JsonCodec.asBoolean(m, "tabTag", true));
            if (m.containsKey("glowOutline")) b.glowOutline(JsonCodec.asBoolean(m, "glowOutline", true));
            if (m.containsKey("glowScope")) b.glowScope(JsonCodec.asString(m, "glowScope", "everyone"));
            if (m.containsKey("hideName")) b.hideName(JsonCodec.asBoolean(m, "hideName", false));
            if (m.containsKey("alias")) b.alias(JsonCodec.asString(m, "alias", ""));
            staffList.add(b.build());
        }

        List<CreatorEntry> creators = new ArrayList<CreatorEntry>();
        for (Object item : JsonCodec.asList(root, "creators")) {
            if (!(item instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) item;
            String uuid = JsonCodec.asString(m, "uuid", "");
            String name = JsonCodec.asString(m, "name", "");
            String label = JsonCodec.asString(m, "label", "Creator");
            Set<String> perks = new LinkedHashSet<String>();
            for (Object p : JsonCodec.asList(m, "perks")) {
                if (p != null) perks.add(String.valueOf(p));
            }
            boolean announce = JsonCodec.asBoolean(m, "announce", true);
            boolean badge = JsonCodec.asBoolean(m, "badge", true);
            creators.add(new CreatorEntry(uuid, name, label, perks, announce, badge));
        }

        Map<String, FounderTier> founders = new LinkedHashMap<String, FounderTier>();
        for (Object item : JsonCodec.asList(root, "founders")) {
            if (!(item instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) item;
            String name = JsonCodec.asString(m, "name", "");
            FounderTier tier = FounderTier.fromString(JsonCodec.asString(m, "tier", "supporter"));
            if (!name.isEmpty()) {
                founders.put(name.toLowerCase(), tier);
            }
        }

        return new RosterSnapshot(
                schemaVersion, bypassesEnabled, generatedAt, syncInterval, trustProxyDefault,
                reportEndpoint, respondEndpoint, cooldown, maxContext,
                packUrl, packSha1, packRequired, security,
                staffList, creators, founders, fallback
        );
    }

    public String getLastStatus() { return lastStatus; }
    public long getLastSuccessMillis() { return lastSuccessMillis; }

    private void saveCacheQuietly(String rawJson) {
        if (cacheFile == null || rawJson == null) return;
        try {
            if (cacheFile.getParentFile() != null) {
                cacheFile.getParentFile().mkdirs();
            }
            try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                fos.write(rawJson.getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable ignored) {}
    }

    private static String readFileUtf8(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file)) {
            return readStreamUtf8(fis);
        }
    }

    private static String readStreamUtf8(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
