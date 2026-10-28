package online.treehost.staff.core.roster;

import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.FounderTier;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;

import java.util.Optional;
import java.util.UUID;

/**
 * Dual-factor Mojang identity verifier (normalized UUID + case-insensitive username).
 * Enforces the online-mode / proxy-trust gate and global bypassesEnabled kill switch.
 */
public final class DualIdentityVerifier {

    public enum VerificationStatus {
        VERIFIED_STAFF,
        IDENTITY_MISMATCH,
        NOT_STAFF
    }

    public static final class VerificationResult {
        private final VerificationStatus status;
        private final StaffEntry staffEntry;

        public VerificationResult(VerificationStatus status, StaffEntry staffEntry) {
            this.status = status;
            this.staffEntry = staffEntry;
        }

        public VerificationStatus getStatus() { return status; }
        public StaffEntry getStaffEntry() { return staffEntry; }
        public boolean isVerifiedStaff() { return status == VerificationStatus.VERIFIED_STAFF && staffEntry != null; }
        public boolean isIdentityMismatch() { return status == VerificationStatus.IDENTITY_MISMATCH; }
    }

    private DualIdentityVerifier() {}

    /**
     * Verifies a staff candidate when trusted (online-mode=true OR trustProxy=true).
     * Rejects mismatched UUIDs on staff names as IDENTITY_MISMATCH.
     */
    public static VerificationResult verifyStaff(RosterSnapshot snapshot,
                                                   UUID uuid,
                                                   String username,
                                                   boolean trustedMode) {
        if (snapshot == null || !trustedMode || !snapshot.isBypassesEnabled() || username == null) {
            return new VerificationResult(VerificationStatus.NOT_STAFF, null);
        }

        StaffEntry byName = snapshot.findByName(username);
        StaffEntry byUuid = uuid != null ? snapshot.findByUuid(uuid) : null;

        // If UUID belongs to an active staff member but name differs (or vice-versa), flag mismatch
        if (byUuid != null && !byUuid.getName().equalsIgnoreCase(username.trim())) {
            if (byUuid.getRole().hasStaffPowers()) {
                return new VerificationResult(VerificationStatus.IDENTITY_MISMATCH, null);
            }
        }

        if (byName == null || !byName.getRole().hasStaffPowers()) {
            return new VerificationResult(VerificationStatus.NOT_STAFF, null);
        }

        String expectedUuid = byName.getNormalizedUuid();
        if (!expectedUuid.isEmpty()) {
            if (uuid == null || !expectedUuid.equals(StaffEntry.normalizeUuid(uuid))) {
                return new VerificationResult(VerificationStatus.IDENTITY_MISMATCH, null);
            }
        }

        return new VerificationResult(VerificationStatus.VERIFIED_STAFF, byName);
    }

    public static Optional<CreatorEntry> verifyCreator(RosterSnapshot snapshot,
                                                       String username,
                                                       boolean trustedMode) {
        if (snapshot == null || !trustedMode || username == null) {
            return Optional.empty();
        }
        // Staff badges/powers take precedence over creator perks
        StaffEntry staff = snapshot.findByName(username);
        if (staff != null && staff.getRole().hasStaffPowers()) {
            return Optional.empty();
        }
        return Optional.ofNullable(snapshot.findCreatorByName(username));
    }

    public static Optional<FounderTier> verifyFounder(RosterSnapshot snapshot,
                                                      String username,
                                                      boolean trustedMode) {
        if (snapshot == null || !trustedMode || username == null) {
            return Optional.empty();
        }
        return Optional.ofNullable(snapshot.findFounderByName(username));
    }
}
