package online.treehost.staff.core.security;

import online.treehost.staff.core.model.RosterSnapshot;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Deque;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Sliding-window behavioral threat monitor tracking chat spam, command spam,
 * combat hit-rate spikes, and mid-air hover anomalies with 30s threat decay.
 */
public class AdaptiveSecurityMonitor {

    private final Map<UUID, Deque<Long>> chatTimestamps = new ConcurrentHashMap<UUID, Deque<Long>>();
    private final Map<UUID, Deque<Long>> commandTimestamps = new ConcurrentHashMap<UUID, Deque<Long>>();
    private final Map<UUID, Deque<Long>> hitTimestamps = new ConcurrentHashMap<UUID, Deque<Long>>();
    private final Map<UUID, Long> airHoverStart = new ConcurrentHashMap<UUID, Long>();
    private final Map<UUID, Integer> threatLevels = new ConcurrentHashMap<UUID, Integer>();
    private final Set<UUID> secFrozen = Collections.newSetFromMap(new ConcurrentHashMap<UUID, Boolean>());
    private final Map<UUID, Long> lastStaffAlert = new ConcurrentHashMap<UUID, Long>();

    public int getThreatLevel(UUID uuid) {
        if (uuid == null) return 0;
        Integer val = threatLevels.get(uuid);
        return val != null ? val.intValue() : 0;
    }

    public boolean isSecFrozen(UUID uuid) {
        return uuid != null && secFrozen.contains(uuid);
    }

    public void setSecFrozen(UUID uuid, boolean frozen) {
        if (uuid == null) return;
        if (frozen) {
            secFrozen.add(uuid);
        } else {
            secFrozen.remove(uuid);
            threatLevels.put(uuid, 0);
        }
    }

    public void clearPlayer(UUID uuid) {
        if (uuid == null) return;
        chatTimestamps.remove(uuid);
        commandTimestamps.remove(uuid);
        hitTimestamps.remove(uuid);
        airHoverStart.remove(uuid);
        threatLevels.remove(uuid);
        secFrozen.remove(uuid);
        lastStaffAlert.remove(uuid);
    }

    /**
     * Records a chat message in a 5-second sliding window.
     * @return true if threat reached freeze threshold.
     */
    public boolean recordChat(UUID uuid, boolean immune, RosterSnapshot.SecurityThresholds thresholds, long nowMillis) {
        if (uuid == null || immune) return false;
        int count = recordWindowEvent(chatTimestamps, uuid, nowMillis, 5000L);
        if (count > thresholds.getChatSpamMaxPer5s()) {
            return addThreat(uuid, 25, thresholds.getFreezeThreatThreshold());
        }
        return false;
    }

    public boolean recordCommand(UUID uuid, boolean immune, RosterSnapshot.SecurityThresholds thresholds, long nowMillis) {
        if (uuid == null || immune) return false;
        int count = recordWindowEvent(commandTimestamps, uuid, nowMillis, 5000L);
        if (count > thresholds.getCommandSpamMaxPer5s()) {
            return addThreat(uuid, 30, thresholds.getFreezeThreatThreshold());
        }
        return false;
    }

    public boolean recordAttack(UUID uuid, boolean immune, RosterSnapshot.SecurityThresholds thresholds, long nowMillis) {
        if (uuid == null || immune) return false;
        int count = recordWindowEvent(hitTimestamps, uuid, nowMillis, 1000L);
        if (count > thresholds.getCombatHitMaxPerSec()) {
            return addThreat(uuid, 35, thresholds.getFreezeThreatThreshold());
        }
        return false;
    }

    public boolean recordAirState(UUID uuid, boolean immune, boolean unsupportedInAir,
                                  RosterSnapshot.SecurityThresholds thresholds, long nowMillis) {
        if (uuid == null || immune || !unsupportedInAir) {
            if (uuid != null) airHoverStart.remove(uuid);
            return false;
        }
        Long started = airHoverStart.putIfAbsent(uuid, Long.valueOf(nowMillis));
        if (started != null && (nowMillis - started.longValue()) >= (thresholds.getMidAirHoverSeconds() * 1000L)) {
            airHoverStart.put(uuid, Long.valueOf(nowMillis));
            return addThreat(uuid, 30, thresholds.getFreezeThreatThreshold());
        }
        return false;
    }

    public void decayAll(int decayAmount) {
        int step = Math.max(1, decayAmount);
        for (Map.Entry<UUID, Integer> entry : threatLevels.entrySet()) {
            int next = Math.max(0, entry.getValue().intValue() - step);
            if (next == 0) {
                threatLevels.remove(entry.getKey());
            } else {
                threatLevels.put(entry.getKey(), Integer.valueOf(next));
            }
        }
    }

    public boolean shouldAlertStaff(UUID suspectUuid, int cooldownSeconds, long nowMillis) {
        if (suspectUuid == null) return false;
        Long last = lastStaffAlert.get(suspectUuid);
        if (last == null || (nowMillis - last.longValue()) >= (cooldownSeconds * 1000L)) {
            lastStaffAlert.put(suspectUuid, Long.valueOf(nowMillis));
            return true;
        }
        return false;
    }

    private int recordWindowEvent(Map<UUID, Deque<Long>> map, UUID uuid, long nowMillis, long windowMs) {
        Deque<Long> deque = map.get(uuid);
        if (deque == null) {
            deque = new ArrayDeque<Long>();
            Deque<Long> existing = map.putIfAbsent(uuid, deque);
            if (existing != null) deque = existing;
        }
        synchronized (deque) {
            deque.addLast(Long.valueOf(nowMillis));
            long cutoff = nowMillis - windowMs;
            while (!deque.isEmpty() && deque.peekFirst().longValue() < cutoff) {
                deque.removeFirst();
            }
            return deque.size();
        }
    }

    private boolean addThreat(UUID uuid, int delta, int freezeThreshold) {
        int current = getThreatLevel(uuid);
        int next = Math.min(100, current + delta);
        threatLevels.put(uuid, Integer.valueOf(next));
        if (next >= freezeThreshold) {
            secFrozen.add(uuid);
            return true;
        }
        return false;
    }
}
