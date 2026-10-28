package online.treehost.staff.core.model;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Server list MOTD configuration parsed from plugins/TreeHostStaff/motd.txt.
 */
public final class MotdConfig {

    private final int intervalSeconds;
    private final List<String> frames;

    public MotdConfig(int intervalSeconds, List<String> frames) {
        this.intervalSeconds = Math.max(1, Math.min(60, intervalSeconds));
        this.frames = frames != null
                ? Collections.unmodifiableList(new ArrayList<String>(frames))
                : Collections.<String>emptyList();
    }

    public static MotdConfig empty() {
        return new MotdConfig(3, Collections.<String>emptyList());
    }

    public boolean isEnabled() {
        return !frames.isEmpty();
    }

    public int getIntervalSeconds() {
        return intervalSeconds;
    }

    public List<String> getFrames() {
        return frames;
    }

    public String currentFrame(long nowMillis) {
        if (frames.isEmpty()) return "";
        if (frames.size() == 1) return frames.get(0);
        int index = (int) ((nowMillis / (intervalSeconds * 1000L)) % frames.size());
        return frames.get(Math.abs(index));
    }
}
