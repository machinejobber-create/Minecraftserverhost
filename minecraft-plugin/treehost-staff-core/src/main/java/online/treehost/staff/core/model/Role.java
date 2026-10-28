package online.treehost.staff.core.model;

import java.util.Locale;

/**
 * All 10 Tree Host RBAC roles with exact badge, OP, immunity, and bypass matrix.
 */
public enum Role {
    OWNER("owner", "Owner", true, true, true, "OWNER", BadgeColor.GOLD),
    ADMIN("admin", "Admin", true, true, true, "STAFF", BadgeColor.GOLD),
    LEAD_DEVELOPER("lead_developer", "Lead Developer", true, true, true, "DEV", BadgeColor.GREEN),
    DEVELOPER("developer", "Developer", true, true, true, "DEV", BadgeColor.GREEN),
    DEVELOPER_TRIAL("developer_trial", "Developer (trial)", true, true, true, "DEV", BadgeColor.GREEN),
    SYSTEMS_ADMINISTRATOR("systems_administrator", "Systems Administrator", true, true, true, "STAFF", BadgeColor.GOLD),
    SYSTEMS_ADMINISTRATOR_TRIAL("systems_administrator_trial", "Systems Administrator (trial)", true, true, true, "STAFF", BadgeColor.GOLD),
    SECURITY("security", "Security", true, true, true, "SECURITY", BadgeColor.BLUE),
    SUPPORT("support", "Support", true, false, true, "STAFF", BadgeColor.GOLD),
    MARKETING("marketing", "Marketing", false, false, false, "", BadgeColor.NONE);

    public enum BadgeColor {
        GOLD("gold", '6'),
        BLUE("aqua", 'b'),
        GREEN("green", 'a'),
        NONE("gray", '7');

        private final String miniName;
        private final char legacyChar;

        BadgeColor(String miniName, char legacyChar) {
            this.miniName = miniName;
            this.legacyChar = legacyChar;
        }

        public String getMiniName() {
            return miniName;
        }

        public char getLegacyChar() {
            return legacyChar;
        }
    }

    private final String id;
    private final String label;
    private final boolean immune;
    private final boolean defaultOp;
    private final boolean bypassAllowed;
    private final String badgeTag;
    private final BadgeColor badgeColor;

    Role(String id,
         String label,
         boolean immune,
         boolean defaultOp,
         boolean bypassAllowed,
         String badgeTag,
         BadgeColor badgeColor) {
        this.id = id;
        this.label = label;
        this.immune = immune;
        this.defaultOp = defaultOp;
        this.bypassAllowed = bypassAllowed;
        this.badgeTag = badgeTag;
        this.badgeColor = badgeColor;
    }

    public String getId() {
        return id;
    }

    public String getLabel() {
        return label;
    }

    public boolean isImmune() {
        return immune;
    }

    public boolean isDefaultOp() {
        return defaultOp;
    }

    public boolean isBypassAllowed() {
        return bypassAllowed;
    }

    /** Staff-menu/chat/vanish access. Marketing keeps in-game staff tools (as before) but stays
     *  non-immune, non-op and without bypasses — those come from the other flags. */
    public boolean hasStaffPowers() {
        return immune || this == MARKETING;
    }

    public String getBadgeTag() {
        return badgeTag;
    }

    public BadgeColor getBadgeColor() {
        return badgeColor;
    }

    public String formatLegacyBadge() {
        if (!hasStaffPowers() || badgeTag.isEmpty()) {
            return "";
        }
        return "\u00a7" + badgeColor.getLegacyChar() + "\u00a7lTH | " + badgeTag + " \u00a7r";
    }

    public String formatMiniMessageBadge() {
        if (!hasStaffPowers() || badgeTag.isEmpty()) {
            return "";
        }
        return "<" + badgeColor.getMiniName() + "><bold>TH | " + badgeTag + "</bold></" + badgeColor.getMiniName() + "> ";
    }

    /**
     * Resolves website RBAC ids ("sysadmin", "lead-developer", "staff"), schema ids ("systems_administrator"),
     * and display labels ("Developer (trial)", "Systems Administrator (trial)") uniformly.
     * Unknown or panel-only roles default fail-closed to MARKETING.
     */
    public static Role fromString(String raw) {
        if (raw == null) {
            return MARKETING;
        }
        String norm = raw.trim().toLowerCase(Locale.ROOT)
                .replace('-', '_')
                .replace("(", "")
                .replace(")", "")
                .replaceAll("\\s+", "_");
        if ("owner".equals(norm)) return OWNER;
        if ("admin".equals(norm)) return ADMIN;
        if ("lead_developer".equals(norm) || "lead_dev".equals(norm)) return LEAD_DEVELOPER;
        if ("developer".equals(norm) || "dev".equals(norm)) return DEVELOPER;
        if ("developer_trial".equals(norm) || "trial_developer".equals(norm)) return DEVELOPER_TRIAL;
        if ("systems_administrator".equals(norm) || "sysadmin".equals(norm)) return SYSTEMS_ADMINISTRATOR;
        if ("systems_administrator_trial".equals(norm) || "sysadmin_trial".equals(norm)) return SYSTEMS_ADMINISTRATOR_TRIAL;
        if ("security".equals(norm) || "sec".equals(norm)) return SECURITY;
        if ("support".equals(norm) || "staff".equals(norm)) return SUPPORT;
        return MARKETING;
    }
}
