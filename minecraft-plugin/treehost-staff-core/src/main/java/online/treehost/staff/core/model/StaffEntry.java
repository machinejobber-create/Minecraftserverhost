package online.treehost.staff.core.model;

import java.util.Locale;
import java.util.UUID;

/**
 * Immutable verified staff record combined from remote staff-source.json and local staff.txt overrides.
 */
public final class StaffEntry {

    private final String normalizedUuid;
    private final String name;
    private final Role role;
    private final boolean autoOp;
    private final boolean immune;
    private final boolean bypassWhitelist;
    private final boolean bypassFull;
    private final boolean bypassMaintenance;
    private final boolean announceOnJoin;
    private final boolean badgeAboveHead;
    private final boolean tabTag;
    private final boolean glowOutline;
    private final String glowScope;
    private final boolean hideName;
    private final String alias;

    public StaffEntry(String normalizedUuid,
                      String name,
                      Role role,
                      boolean autoOp,
                      boolean immune,
                      boolean bypassWhitelist,
                      boolean bypassFull,
                      boolean bypassMaintenance,
                      boolean announceOnJoin,
                      boolean badgeAboveHead,
                      boolean tabTag,
                      boolean glowOutline,
                      String glowScope,
                      boolean hideName,
                      String alias) {
        this.normalizedUuid = normalizeUuid(normalizedUuid);
        this.name = name != null ? name.trim() : "";
        this.role = role != null ? role : Role.MARKETING;
        boolean powers = this.role.hasStaffPowers();
        this.immune = powers && immune && this.role.isImmune();
        this.autoOp = powers && autoOp;
        this.bypassWhitelist = powers && bypassWhitelist && this.role.isBypassAllowed();
        this.bypassFull = powers && bypassFull && this.role.isBypassAllowed();
        this.bypassMaintenance = powers && bypassMaintenance && this.role.isBypassAllowed();
        this.announceOnJoin = powers && announceOnJoin;
        this.badgeAboveHead = powers && badgeAboveHead;
        this.tabTag = powers && tabTag;
        this.glowOutline = powers && glowOutline;
        this.glowScope = "staff".equalsIgnoreCase(glowScope) ? "staff" : "everyone";
        this.hideName = powers && hideName;
        this.alias = sanitizeAlias(alias);
    }

    public static String normalizeUuid(String raw) {
        if (raw == null) return "";
        return raw.trim().replace("-", "").toLowerCase(Locale.ROOT);
    }

    public static String normalizeUuid(UUID uuid) {
        if (uuid == null) return "";
        return normalizeUuid(uuid.toString());
    }

    public static UUID parseUuidOrNull(String raw) {
        String norm = normalizeUuid(raw);
        if (norm.length() != 32) return null;
        try {
            String dashed = norm.substring(0, 8) + "-" + norm.substring(8, 12) + "-"
                    + norm.substring(12, 16) + "-" + norm.substring(16, 20) + "-" + norm.substring(20, 32);
            return UUID.fromString(dashed);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String sanitizeAlias(String raw) {
        if (raw == null) return "";
        String cleaned = raw.trim().replaceAll("[^A-Za-z0-9_ ]", "");
        return cleaned.length() > 16 ? cleaned.substring(0, 16) : cleaned;
    }

    public String getNormalizedUuid() {
        return normalizedUuid;
    }

    public UUID getUuidOrNull() {
        return parseUuidOrNull(normalizedUuid);
    }

    public String getName() {
        return name;
    }

    public Role getRole() {
        return role;
    }

    public boolean isAutoOp() {
        return autoOp;
    }

    public boolean isImmune() {
        return immune;
    }

    public boolean isBypassWhitelist() {
        return bypassWhitelist;
    }

    public boolean isBypassFull() {
        return bypassFull;
    }

    public boolean isBypassMaintenance() {
        return bypassMaintenance;
    }

    public boolean isAnnounceOnJoin() {
        return announceOnJoin;
    }

    public boolean isBadgeAboveHead() {
        return badgeAboveHead;
    }

    public boolean isTabTag() {
        return tabTag;
    }

    public boolean isGlowOutline() {
        return glowOutline;
    }

    public String getGlowScope() {
        return glowScope;
    }

    public boolean isHideName() {
        return hideName;
    }

    public String getAlias() {
        return alias;
    }

    public Builder toBuilder() {
        return new Builder(this);
    }

    public static Builder builder(String uuid, String name, Role role) {
        return new Builder(uuid, name, role);
    }

    public static final class Builder {
        private String normalizedUuid;
        private String name;
        private Role role;
        private boolean autoOp;
        private boolean immune;
        private boolean bypassWhitelist;
        private boolean bypassFull;
        private boolean bypassMaintenance;
        private boolean announceOnJoin = true;
        private boolean badgeAboveHead = true;
        private boolean tabTag = true;
        private boolean glowOutline = true;
        private String glowScope = "everyone";
        private boolean hideName = false;
        private String alias = "";

        public Builder(String uuid, String name, Role role) {
            this.normalizedUuid = normalizeUuid(uuid);
            this.name = name;
            this.role = role != null ? role : Role.MARKETING;
            this.autoOp = this.role.isDefaultOp();
            this.immune = this.role.isImmune();
            this.bypassWhitelist = this.role.isBypassAllowed();
            this.bypassFull = this.role.isBypassAllowed();
            this.bypassMaintenance = this.role.isBypassAllowed();
        }

        private Builder(StaffEntry base) {
            this.normalizedUuid = base.normalizedUuid;
            this.name = base.name;
            this.role = base.role;
            this.autoOp = base.autoOp;
            this.immune = base.immune;
            this.bypassWhitelist = base.bypassWhitelist;
            this.bypassFull = base.bypassFull;
            this.bypassMaintenance = base.bypassMaintenance;
            this.announceOnJoin = base.announceOnJoin;
            this.badgeAboveHead = base.badgeAboveHead;
            this.tabTag = base.tabTag;
            this.glowOutline = base.glowOutline;
            this.glowScope = base.glowScope;
            this.hideName = base.hideName;
            this.alias = base.alias;
        }

        public Builder autoOp(boolean v) { this.autoOp = v; return this; }
        public Builder immune(boolean v) { this.immune = v; return this; }
        public Builder bypassWhitelist(boolean v) { this.bypassWhitelist = v; return this; }
        public Builder bypassFull(boolean v) { this.bypassFull = v; return this; }
        public Builder bypassMaintenance(boolean v) { this.bypassMaintenance = v; return this; }
        public Builder announceOnJoin(boolean v) { this.announceOnJoin = v; return this; }
        public Builder badgeAboveHead(boolean v) { this.badgeAboveHead = v; return this; }
        public Builder tabTag(boolean v) { this.tabTag = v; return this; }
        public Builder glowOutline(boolean v) { this.glowOutline = v; return this; }
        public Builder glowScope(String v) { this.glowScope = v; return this; }
        public Builder hideName(boolean v) { this.hideName = v; return this; }
        public Builder alias(String v) { this.alias = v; return this; }

        public StaffEntry build() {
            return new StaffEntry(
                    normalizedUuid, name, role, autoOp, immune,
                    bypassWhitelist, bypassFull, bypassMaintenance,
                    announceOnJoin, badgeAboveHead, tabTag, glowOutline,
                    glowScope, hideName, alias
            );
        }
    }
}
