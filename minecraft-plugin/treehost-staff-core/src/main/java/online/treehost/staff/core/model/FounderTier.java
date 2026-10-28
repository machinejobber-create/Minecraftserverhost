package online.treehost.staff.core.model;

import java.util.Locale;

/**
 * Launch fund supporter tier parsed from founders.txt or staff-source.json.
 */
public enum FounderTier {
    SUPPORTER("supporter", "\u00a7d\u2665 SUPPORTER \u00a7r", "<light_purple>\u2665 SUPPORTER</light_purple> "),
    FOUNDER("founder", "\u00a76\u2605 FOUNDER \u00a7r", "<gold>\u2605 FOUNDER</gold> "),
    LEGEND("legend", "\u00a7b\u2726 LEGEND \u00a7r", "<aqua>\u2726 LEGEND</aqua> ");

    private final String id;
    private final String legacyBadge;
    private final String miniMessageBadge;

    FounderTier(String id, String legacyBadge, String miniMessageBadge) {
        this.id = id;
        this.legacyBadge = legacyBadge;
        this.miniMessageBadge = miniMessageBadge;
    }

    public String getId() {
        return id;
    }

    public String getLegacyBadge() {
        return legacyBadge;
    }

    public String getMiniMessageBadge() {
        return miniMessageBadge;
    }

    public static FounderTier fromString(String raw) {
        if (raw == null) return SUPPORTER;
        String norm = raw.trim().toLowerCase(Locale.ROOT);
        if ("legend".equals(norm)) return LEGEND;
        if ("founder".equals(norm)) return FOUNDER;
        return SUPPORTER;
    }
}
