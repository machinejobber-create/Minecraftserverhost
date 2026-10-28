package online.treehost.staff.core.model;

import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Immutable atomic snapshot combining remote staff-source.json configuration and staff/creator/founder records.
 */
public final class RosterSnapshot {

    // Remote roster fetching is DISABLED by default: staff/creator/founder data comes from the
    // website-written local files (staff.txt, creators.txt, founders.txt). An https URL may be
    // passed explicitly to re-enable it, but it must be a Tree Host-controlled, signed endpoint —
    // never a personal account.
    public static final String DEFAULT_ROSTER_URL = "";
    public static final String DEFAULT_PACK_URL = "https://treehost.online/res/staff-pack.zip";
    public static final String DEFAULT_PACK_HASH = "42e30f685ef4db5a2279f02214b67fea6d74027e";
    public static final String DEFAULT_REPORT_URL = "https://treehost.online/api/game-reports";
    public static final String DEFAULT_RESPOND_URL = "https://treehost.online/api/game-reports/respond";

    public static final class SecurityThresholds {
        private final int chatSpamMaxPer5s;
        private final int commandSpamMaxPer5s;
        private final int combatHitMaxPerSec;
        private final int midAirHoverSeconds;
        private final int freezeThreatThreshold;
        private final int decayPer30s;
        private final int staffAlertCooldownSeconds;

        public SecurityThresholds(int chatSpamMaxPer5s,
                                  int commandSpamMaxPer5s,
                                  int combatHitMaxPerSec,
                                  int midAirHoverSeconds,
                                  int freezeThreatThreshold,
                                  int decayPer30s,
                                  int staffAlertCooldownSeconds) {
            this.chatSpamMaxPer5s = Math.max(2, chatSpamMaxPer5s);
            this.commandSpamMaxPer5s = Math.max(2, commandSpamMaxPer5s);
            this.combatHitMaxPerSec = Math.max(5, combatHitMaxPerSec);
            this.midAirHoverSeconds = Math.max(2, midAirHoverSeconds);
            this.freezeThreatThreshold = Math.max(10, Math.min(100, freezeThreatThreshold));
            this.decayPer30s = Math.max(1, decayPer30s);
            this.staffAlertCooldownSeconds = Math.max(1, staffAlertCooldownSeconds);
        }

        public static SecurityThresholds defaults() {
            return new SecurityThresholds(6, 8, 18, 5, 80, 10, 15);
        }

        public int getChatSpamMaxPer5s() { return chatSpamMaxPer5s; }
        public int getCommandSpamMaxPer5s() { return commandSpamMaxPer5s; }
        public int getCombatHitMaxPerSec() { return combatHitMaxPerSec; }
        public int getMidAirHoverSeconds() { return midAirHoverSeconds; }
        public int getFreezeThreatThreshold() { return freezeThreatThreshold; }
        public int getDecayPer30s() { return decayPer30s; }
        public int getStaffAlertCooldownSeconds() { return staffAlertCooldownSeconds; }
    }

    private final int schemaVersion;
    private final boolean bypassesEnabled;
    private final String generatedAt;
    private final int syncIntervalSeconds;
    private final boolean trustProxyDefault;
    private final String reportEndpoint;
    private final String respondEndpoint;
    private final int reportCooldownSeconds;
    private final int maxContextLines;
    private final String packUrl;
    private final String packSha1;
    private final boolean packRequired;
    private final SecurityThresholds securityThresholds;

    private final Map<String, StaffEntry> staffByUuid;
    private final Map<String, StaffEntry> staffByNameLower;
    private final Map<String, CreatorEntry> creatorsByNameLower;
    private final Map<String, FounderTier> foundersByNameLower;
    private final boolean fallback;

    public RosterSnapshot(int schemaVersion,
                          boolean bypassesEnabled,
                          String generatedAt,
                          int syncIntervalSeconds,
                          boolean trustProxyDefault,
                          String reportEndpoint,
                          String respondEndpoint,
                          int reportCooldownSeconds,
                          int maxContextLines,
                          String packUrl,
                          String packSha1,
                          boolean packRequired,
                          SecurityThresholds securityThresholds,
                          Collection<StaffEntry> staff,
                          Collection<CreatorEntry> creators,
                          Map<String, FounderTier> founders,
                          boolean fallback) {
        this.schemaVersion = schemaVersion > 0 ? schemaVersion : 1;
        this.bypassesEnabled = bypassesEnabled;
        this.generatedAt = generatedAt != null ? generatedAt : "";
        this.syncIntervalSeconds = Math.max(5, syncIntervalSeconds);
        this.trustProxyDefault = trustProxyDefault;
        this.reportEndpoint = reportEndpoint != null && !reportEndpoint.isEmpty() ? reportEndpoint : DEFAULT_REPORT_URL;
        this.respondEndpoint = respondEndpoint != null && !respondEndpoint.isEmpty() ? respondEndpoint : DEFAULT_RESPOND_URL;
        this.reportCooldownSeconds = Math.max(5, reportCooldownSeconds);
        this.maxContextLines = Math.max(1, Math.min(20, maxContextLines));
        this.packUrl = packUrl != null && !packUrl.isEmpty() ? packUrl : DEFAULT_PACK_URL;
        this.packSha1 = packSha1 != null && !packSha1.isEmpty() ? packSha1 : DEFAULT_PACK_HASH;
        this.packRequired = packRequired;
        this.securityThresholds = securityThresholds != null ? securityThresholds : SecurityThresholds.defaults();
        this.fallback = fallback;

        Map<String, StaffEntry> byUuid = new LinkedHashMap<String, StaffEntry>();
        Map<String, StaffEntry> byName = new LinkedHashMap<String, StaffEntry>();
        if (staff != null) {
            for (StaffEntry entry : staff) {
                if (entry == null) continue;
                if (!entry.getNormalizedUuid().isEmpty()) {
                    byUuid.put(entry.getNormalizedUuid(), entry);
                }
                if (!entry.getName().isEmpty()) {
                    byName.put(entry.getName().toLowerCase(Locale.ROOT), entry);
                }
            }
        }
        this.staffByUuid = Collections.unmodifiableMap(byUuid);
        this.staffByNameLower = Collections.unmodifiableMap(byName);

        Map<String, CreatorEntry> creatorMap = new LinkedHashMap<String, CreatorEntry>();
        if (creators != null) {
            for (CreatorEntry c : creators) {
                if (c != null && !c.getName().isEmpty()) {
                    creatorMap.put(c.getName().toLowerCase(Locale.ROOT), c);
                }
            }
        }
        this.creatorsByNameLower = Collections.unmodifiableMap(creatorMap);

        Map<String, FounderTier> founderMap = new LinkedHashMap<String, FounderTier>();
        if (founders != null) {
            for (Map.Entry<String, FounderTier> e : founders.entrySet()) {
                if (e.getKey() != null && !e.getKey().trim().isEmpty() && e.getValue() != null) {
                    founderMap.put(e.getKey().trim().toLowerCase(Locale.ROOT), e.getValue());
                }
            }
        }
        this.foundersByNameLower = Collections.unmodifiableMap(founderMap);
    }

    public static RosterSnapshot empty() {
        return new RosterSnapshot(
                2, true, "", 15, false,
                DEFAULT_REPORT_URL, DEFAULT_RESPOND_URL, 60, 10,
                DEFAULT_PACK_URL, DEFAULT_PACK_HASH, false,
                SecurityThresholds.defaults(),
                Collections.<StaffEntry>emptyList(),
                Collections.<CreatorEntry>emptyList(),
                Collections.<String, FounderTier>emptyMap(),
                true
        );
    }

    public int getSchemaVersion() { return schemaVersion; }
    public boolean isBypassesEnabled() { return bypassesEnabled; }
    public String getGeneratedAt() { return generatedAt; }
    public int getSyncIntervalSeconds() { return syncIntervalSeconds; }
    public boolean isTrustProxyDefault() { return trustProxyDefault; }
    public String getReportEndpoint() { return reportEndpoint; }
    public String getRespondEndpoint() { return respondEndpoint; }
    public int getReportCooldownSeconds() { return reportCooldownSeconds; }
    public int getMaxContextLines() { return maxContextLines; }
    public String getPackUrl() { return packUrl; }
    public String getPackSha1() { return packSha1; }
    public boolean isPackRequired() { return packRequired; }
    public SecurityThresholds getSecurityThresholds() { return securityThresholds; }
    public boolean isFallback() { return fallback; }

    public Collection<StaffEntry> getAllStaff() {
        return staffByNameLower.values();
    }

    public int getActiveStaffCount() {
        int count = 0;
        for (StaffEntry s : staffByNameLower.values()) {
            if (s.getRole().hasStaffPowers()) count++;
        }
        return count;
    }

    public StaffEntry findByUuid(UUID uuid) {
        if (uuid == null) return null;
        return staffByUuid.get(StaffEntry.normalizeUuid(uuid));
    }

    public StaffEntry findByName(String name) {
        if (name == null) return null;
        return staffByNameLower.get(name.trim().toLowerCase(Locale.ROOT));
    }

    public CreatorEntry findCreatorByName(String name) {
        if (name == null) return null;
        return creatorsByNameLower.get(name.trim().toLowerCase(Locale.ROOT));
    }

    public FounderTier findFounderByName(String name) {
        if (name == null) return null;
        return foundersByNameLower.get(name.trim().toLowerCase(Locale.ROOT));
    }

    public Collection<CreatorEntry> getAllCreators() {
        return creatorsByNameLower.values();
    }

    public Map<String, FounderTier> getAllFounders() {
        return foundersByNameLower;
    }
}
