package online.treehost.staff.core.model;

/**
 * Maintenance lockout state parsed from plugins/TreeHostStaff/maintenance.txt.
 */
public final class MaintenanceConfig {

    public static final String DEFAULT_MESSAGE = "This server is under maintenance. Please check back soon.";

    private final boolean enabled;
    private final String message;

    public MaintenanceConfig(boolean enabled, String message) {
        this.enabled = enabled;
        String clean = message != null ? message.replace('\r', ' ').replace('\n', ' ').trim() : "";
        if (clean.isEmpty()) clean = DEFAULT_MESSAGE;
        if (clean.length() > 300) clean = clean.substring(0, 300);
        this.message = clean;
    }

    public static MaintenanceConfig disabled() {
        return new MaintenanceConfig(false, DEFAULT_MESSAGE);
    }

    public boolean isEnabled() {
        return enabled;
    }

    public String getMessage() {
        return message;
    }
}
