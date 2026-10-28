package online.treehost.staff.core.util;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses Minecraft release and snapshot version strings from 1.8 through 26.4+
 * (e.g. "1.8.8", "1.19.4", "1.20.4-R0.1-SNAPSHOT", "26.4 Snapshot 10", "26.4 Pre-Release 2").
 */
public final class VersionDetector implements Comparable<VersionDetector> {

    private static final Pattern MAJOR_MINOR_PATCH = Pattern.compile("(\\d+)\\.(\\d+)(?:\\.(\\d+))?");

    private final String raw;
    private final int major;
    private final int minor;
    private final int patch;
    private final boolean snapshot;

    private VersionDetector(String raw, int major, int minor, int patch, boolean snapshot) {
        this.raw = raw != null ? raw : "";
        this.major = major;
        this.minor = minor;
        this.patch = patch;
        this.snapshot = snapshot;
    }

    public static VersionDetector parse(String versionString) {
        String s = versionString != null ? versionString.trim() : "";
        boolean isSnap = s.toLowerCase(Locale.ROOT).contains("snapshot")
                || s.toLowerCase(Locale.ROOT).contains("pre")
                || s.toLowerCase(Locale.ROOT).contains("rc")
                || Pattern.compile("\\d{2}w\\d{2}[a-z]").matcher(s.toLowerCase(Locale.ROOT)).find();

        Matcher m = MAJOR_MINOR_PATCH.matcher(s);
        if (m.find()) {
            int maj = Integer.parseInt(m.group(1));
            int min = Integer.parseInt(m.group(2));
            int pat = m.group(3) != null ? Integer.parseInt(m.group(3)) : 0;
            return new VersionDetector(s, maj, min, pat, isSnap);
        }
        return new VersionDetector(s, 1, 20, 0, isSnap);
    }

    public boolean isAtLeast(int reqMajor, int reqMinor, int reqPatch) {
        if (major != reqMajor) return major > reqMajor;
        if (minor != reqMinor) return minor > reqMinor;
        return patch >= reqPatch;
    }

    public boolean supportsHexColors() {
        return major >= 2 || isAtLeast(1, 16, 0);
    }

    public boolean supportsTextDisplay() {
        return major >= 2 || isAtLeast(1, 19, 4);
    }

    public boolean supportsModernBanList() {
        return major >= 2 || isAtLeast(1, 20, 2);
    }

    public String getRaw() { return raw; }
    public int getMajor() { return major; }
    public int getMinor() { return minor; }
    public int getPatch() { return patch; }
    public boolean isSnapshot() { return snapshot; }

    @Override
    public int compareTo(VersionDetector other) {
        if (this.major != other.major) return Integer.compare(this.major, other.major);
        if (this.minor != other.minor) return Integer.compare(this.minor, other.minor);
        return Integer.compare(this.patch, other.patch);
    }

    @Override
    public String toString() {
        return major + "." + minor + "." + patch + (snapshot ? "-snapshot" : "");
    }
}
