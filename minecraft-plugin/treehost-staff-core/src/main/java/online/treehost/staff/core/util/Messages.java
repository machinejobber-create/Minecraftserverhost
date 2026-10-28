package online.treehost.staff.core.util;

/**
 * Centralized message templates preserving Tree Host branding, neutral rejections,
 * and vanilla concealment responses for non-staff players.
 */
public final class Messages {

    private Messages() {}

    public static final String PREFIX = "\u00a7a\u00a7lTree Host \u00a76\u00bb \u00a7r";
    public static final String VANILLA_UNKNOWN_COMMAND = "Unknown command. Type \"/help\" for help.";
    public static final String VANILLA_NO_PERMISSION = "\u00a7cI'm sorry, but you do not have permission to perform this command. Please contact the server administrators if you believe that this is in error.";
    public static final String AUTH_FAILED = "Authentication failed. Please contact TreeHost support.";
    public static final String STAFF_OFFLINE_UNAVAILABLE = "Staff verification is currently unavailable. Please contact TreeHost support.";
    public static final String MODERATION_BLOCKED = "\u00a7cThat action cannot be completed on this player.";
    public static final String STAFF_JOIN_NOTICE = PREFIX + "\u00a7aA verified Tree Host staff member has joined the server.";
    public static final String SC_PREFIX = "\u00a78[\u00a76\u00a7lTH StaffChat\u00a78] \u00a7e";

    public static String formatCreatorJoin(String name, String label, long nowMillis) {
        return ColorCodec.formatCreatorBadge(label, nowMillis) + "\u00a7f" + name + " \u00a7ejoined the server!";
    }
}
