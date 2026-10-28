package online.treehost.staff.modded;

import net.minecraftforge.fml.common.Mod;

import java.io.File;

/**
 * Forge mod entrypoint compatible with both Forge 1.12.2 (legacy FML @Mod attributes)
 * and Forge 1.13 through 26.4+ (mods.toml + @Mod("treehoststaff")).
 */
@Mod(value = "treehoststaff", modid = "treehoststaff", name = "TreeHostStaff", version = "2.0.0", acceptableRemoteVersions = "*")
public final class TreeHostForgeMod {

    private final ReflectiveModServerBridge bridge;

    public TreeHostForgeMod() {
        this.bridge = new ReflectiveModServerBridge("Forge", new File("."));
        this.bridge.initialize();
    }

    public ReflectiveModServerBridge getBridge() {
        return bridge;
    }
}
