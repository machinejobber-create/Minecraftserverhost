package online.treehost.staff.modded;

import net.neoforged.fml.common.Mod;

import java.io.File;

/**
 * NeoForge mod entrypoint (MC 1.20.2 through 26.4+ & snapshots).
 */
@Mod("treehoststaff")
public final class TreeHostNeoForgeMod {

    private final ReflectiveModServerBridge bridge;

    public TreeHostNeoForgeMod() {
        this.bridge = new ReflectiveModServerBridge("NeoForge", new File("."));
        this.bridge.initialize();
    }

    public ReflectiveModServerBridge getBridge() {
        return bridge;
    }
}
