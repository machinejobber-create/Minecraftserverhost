package online.treehost.staff.core.model;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Creator entry from remote JSON or local creators.txt ("MinecraftName|PlatformLabel|perk,perk").
 * Creators receive no kick/ban immunity and no OP.
 */
public final class CreatorEntry {

    private final String normalizedUuid;
    private final String name;
    private final String label;
    private final Set<String> perks;
    private final boolean announceEnabled;
    private final boolean badgeEnabled;

    public CreatorEntry(String normalizedUuid,
                        String name,
                        String label,
                        Set<String> perks,
                        boolean announceEnabled,
                        boolean badgeEnabled) {
        this.normalizedUuid = StaffEntry.normalizeUuid(normalizedUuid);
        this.name = name != null ? name.trim() : "";
        String cleanLabel = label != null ? label.replaceAll("[^A-Za-z0-9 ]", "").trim() : "";
        if (cleanLabel.isEmpty()) cleanLabel = "Creator";
        if (cleanLabel.length() > 16) cleanLabel = cleanLabel.substring(0, 16);
        this.label = cleanLabel;
        Set<String> copy = new LinkedHashSet<String>();
        if (perks != null) {
            for (String p : perks) {
                if (p != null && !p.trim().isEmpty()) {
                    copy.add(p.trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        this.perks = Collections.unmodifiableSet(copy);
        this.announceEnabled = announceEnabled;
        this.badgeEnabled = badgeEnabled;
    }

    public String getNormalizedUuid() { return normalizedUuid; }
    public String getName() { return name; }
    public String getLabel() { return label; }
    public Set<String> getPerks() { return perks; }
    public boolean hasPerk(String perk) { return perk != null && perks.contains(perk.toLowerCase(Locale.ROOT)); }
    public boolean isAnnounceEnabled() { return announceEnabled && hasPerk("announce"); }
    public boolean isBadgeEnabled() { return badgeEnabled && hasPerk("badge"); }
    public boolean canJoinFull() { return hasPerk("joinfull"); }
    public boolean canBypassWhitelist() { return hasPerk("whitelist"); }
    public boolean canVanish() { return hasPerk("vanish"); }
    public boolean canNick() { return hasPerk("nick"); }
    public boolean canFly() { return hasPerk("fly"); }
}
