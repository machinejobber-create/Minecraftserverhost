package online.treehost.staff.modded;

import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.api.ModInitializer;

import java.io.File;

/**
 * Fabric ModInitializer & DedicatedServerModInitializer entrypoint (MC 1.14 - 26.4+ & snapshots).
 */
public final class TreeHostFabricMod implements ModInitializer, DedicatedServerModInitializer {

    private static volatile ReflectiveModServerBridge sharedBridge;

    @Override
    public void onInitialize() {
        ensureStarted("Fabric");
    }

    @Override
    public void onInitializeServer() {
        ensureStarted("Fabric-Server");
    }

    private static synchronized void ensureStarted(String platform) {
        if (sharedBridge == null) {
            sharedBridge = new ReflectiveModServerBridge(platform, new File("."));
            sharedBridge.initialize();
        }
    }

    public static ReflectiveModServerBridge getBridge() {
        return sharedBridge;
    }
}
