package online.treehost.staff.core.security;

import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Intercepts moderation commands (kick/ban/mute/jail/kill/deop) and identity commands
 * (nick/disguise/skin/rename) targeting immune Tree Host staff.
 */
public class ModerationInterceptor {

    public enum InterceptionKind {
        NONE,
        MODERATION_COMMAND,
        IDENTITY_COMMAND
    }

    public static final class InterceptionDecision {
        private final InterceptionKind kind;
        private final String targetName;
        private final String commandLabel;

        public InterceptionDecision(InterceptionKind kind, String targetName, String commandLabel) {
            this.kind = kind;
            this.targetName = targetName;
            this.commandLabel = commandLabel;
        }

        public boolean isBlocked() { return kind != InterceptionKind.NONE; }
        public InterceptionKind getKind() { return kind; }
        public String getTargetName() { return targetName; }
        public String getCommandLabel() { return commandLabel; }
    }

    public static final Set<String> MODERATION_COMMANDS = Collections.unmodifiableSet(new HashSet<String>(Arrays.asList(
            "kick", "ban", "ban-ip", "banip", "ipban", "ip-ban", "tempban", "tempbanip", "tempipban",
            "mute", "tempmute", "jail", "ekick", "eban", "ebanip", "etempban", "kickall", "kill", "deop",
            "cban", "ckick"
    )));

    public static final Set<String> IDENTITY_COMMANDS = Collections.unmodifiableSet(new HashSet<String>(Arrays.asList(
            "nick", "nickname", "enick", "setnick", "nickother", "disguise", "d", "dis",
            "disguiseplayer", "dplayer", "skin", "setskin", "skins", "changeskin", "skinset",
            "rename", "rn", "identity", "fakename", "fakeplayer"
    )));

    private static final long ALERT_THROTTLE_MS = 15_000L;
    private final Map<String, Long> alertTimestamps = new ConcurrentHashMap<String, Long>();

    public static String stripNamespace(String rawToken) {
        if (rawToken == null) return "";
        String t = rawToken.trim().toLowerCase(Locale.ROOT);
        if (t.startsWith("/")) t = t.substring(1);
        int colon = t.indexOf(':');
        if (colon >= 0) {
            t = t.substring(colon + 1);
        }
        return t;
    }

    /**
     * Evaluates a raw command string against verified immune staff in the active snapshot.
     */
    public InterceptionDecision evaluate(String rawCommand,
                                         String actorName,
                                         RosterSnapshot snapshot,
                                         boolean trustedMode) {
        if (rawCommand == null || snapshot == null || !trustedMode || !snapshot.isBypassesEnabled()) {
            return new InterceptionDecision(InterceptionKind.NONE, "", "");
        }
        String trimmed = rawCommand.trim();
        if (trimmed.isEmpty()) {
            return new InterceptionDecision(InterceptionKind.NONE, "", "");
        }
        String[] parts = trimmed.split("\\s+");
        String label = stripNamespace(parts[0]);

        boolean isMod = MODERATION_COMMANDS.contains(label);
        boolean isId = !isMod && IDENTITY_COMMANDS.contains(label);
        if (!isMod && !isId) {
            return new InterceptionDecision(InterceptionKind.NONE, "", label);
        }

        // Kickall protects online verified staff when enforced by listener, or any target arg matching immune staff
        for (int i = 1; i < parts.length; i++) {
            String arg = parts[i].trim();
            if (arg.startsWith("-")) continue;
            StaffEntry target = snapshot.findByName(arg);
            if (target != null && target.isImmune()) {
                // Allow a staff member to run identity commands on themselves only
                if (isId && actorName != null && actorName.equalsIgnoreCase(target.getName())) {
                    continue;
                }
                return new InterceptionDecision(
                        isMod ? InterceptionKind.MODERATION_COMMAND : InterceptionKind.IDENTITY_COMMAND,
                        target.getName(),
                        label
                );
            }
        }
        return new InterceptionDecision(InterceptionKind.NONE, "", label);
    }

    public boolean shouldSendTargetedAlert(String staffName, long nowMillis) {
        if (staffName == null) return false;
        String key = staffName.trim().toLowerCase(Locale.ROOT);
        Long prev = alertTimestamps.get(key);
        if (prev == null || (nowMillis - prev.longValue()) >= ALERT_THROTTLE_MS) {
            alertTimestamps.put(key, Long.valueOf(nowMillis));
            return true;
        }
        return false;
    }
}
