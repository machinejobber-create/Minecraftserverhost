package online.treehost.staff.core.model;

/**
 * Exact report reason keys accepted by Tree Host POST /api/game-reports.
 */
public enum ReportReason {
    TOS("tos", "Terms of Service violation"),
    HARASSMENT("harassment", "Harassment or hate speech"),
    THREATS("threats", "Threats or real-world harm"),
    INAPPROPRIATE("inappropriate", "Inappropriate name, skin or build"),
    SPAM("spam", "Spam or advertising"),
    CHEATING("cheating", "Cheating or hacks"),
    OTHER("other", "Something else");

    private final String key;
    private final String label;

    ReportReason(String key, String label) {
        this.key = key;
        this.label = label;
    }

    public String getKey() {
        return key;
    }

    public String getLabel() {
        return label;
    }

    public static ReportReason fromKey(String raw) {
        if (raw == null) return OTHER;
        String k = raw.trim().toLowerCase();
        for (ReportReason r : values()) {
            if (r.key.equals(k)) return r;
        }
        if ("chat".equals(k)) return HARASSMENT;
        if ("griefing".equals(k)) return OTHER;
        if ("skin".equals(k)) return INAPPROPRIATE;
        return OTHER;
    }
}
