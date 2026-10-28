package online.treehost.staff.bukkit;

import online.treehost.staff.core.storage.LocalStateFiles;
import org.bukkit.Server;
import org.bukkit.configuration.file.YamlConfiguration;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Properties;

/**
 * Verifies proxy forwarding configuration on Bukkit/Paper/Spigot/Folia servers.
 * Only trusts offline-mode identities when Paper Velocity Modern Forwarding has a non-empty secret
 * & online-mode=true, OR Spigot bungeecord=true is paired with host #trust=proxy or loopback 127.0.0.1.
 */
public final class BukkitProxyTrust {

    private BukkitProxyTrust() {}

    public static boolean isProxyTrusted(Server server, File dataFolder) {
        if (server != null && server.getOnlineMode()) {
            return true;
        }
        File root = resolveServerRoot(dataFolder);
        if (isVelocityModernForwarding(root)) {
            return true;
        }
        boolean bungee = isRuntimeSpigotBungee(server) || isFileSpigotBungee(root);
        if (!bungee || isPaperBungeeOffline(root)) {
            return false;
        }
        boolean hasMarker = new LocalStateFiles(dataFolder).readLocalStaffTxt().proxyTrusted;
        boolean loopback = isLoopbackServerIp(root);
        return hasMarker || loopback;
    }

    public static File resolveServerRoot(File dataFolder) {
        if (dataFolder != null) {
            File plugins = dataFolder.getParentFile();
            if (plugins != null && "plugins".equalsIgnoreCase(plugins.getName())) {
                File root = plugins.getParentFile();
                if (root != null) return root;
            }
        }
        return new File(".");
    }

    static boolean isVelocityModernForwarding(File root) {
        File paperGlobal = new File(new File(root, "config"), "paper-global.yml");
        if (paperGlobal.isFile()) {
            try {
                YamlConfiguration yml = loadYaml(paperGlobal);
                if (yml.getBoolean("proxies.velocity.enabled", false)
                        && yml.getBoolean("proxies.velocity.online-mode", false)
                        && !yml.getString("proxies.velocity.secret", "").trim().isEmpty()) {
                    return true;
                }
            } catch (Throwable ignored) {}
        }
        File paperYml = new File(root, "paper.yml");
        if (paperYml.isFile()) {
            try {
                YamlConfiguration yml = loadYaml(paperYml);
                if (yml.getBoolean("settings.velocity-support.enabled", false)
                        && yml.getBoolean("settings.velocity-support.online-mode", false)
                        && !yml.getString("settings.velocity-support.secret", "").trim().isEmpty()) {
                    return true;
                }
            } catch (Throwable ignored) {}
        }
        return false;
    }

    static boolean isPaperBungeeOffline(File root) {
        File paperGlobal = new File(new File(root, "config"), "paper-global.yml");
        if (paperGlobal.isFile()) {
            try {
                YamlConfiguration yml = loadYaml(paperGlobal);
                if (yml.contains("proxies.bungee-cord.online-mode")
                        && !yml.getBoolean("proxies.bungee-cord.online-mode", true)) {
                    return true;
                }
            } catch (Throwable ignored) {}
        }
        return false;
    }

    static boolean isFileSpigotBungee(File root) {
        File spigotYml = new File(root, "spigot.yml");
        if (!spigotYml.isFile()) return false;
        try {
            return loadYaml(spigotYml).getBoolean("settings.bungeecord", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    static boolean isLoopbackServerIp(File root) {
        File propsFile = new File(root, "server.properties");
        if (!propsFile.isFile()) return false;
        Properties props = new Properties();
        try (InputStreamReader r = new InputStreamReader(new FileInputStream(propsFile), StandardCharsets.UTF_8)) {
            props.load(r);
            String ip = props.getProperty("server-ip", "").trim();
            return "127.0.0.1".equals(ip) || "localhost".equalsIgnoreCase(ip) || "::1".equals(ip) || "[::1]".equals(ip);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean isRuntimeSpigotBungee(Server server) {
        if (server == null) return false;
        try {
            Object spigot = server.getClass().getMethod("spigot").invoke(server);
            Object config = spigot.getClass().getMethod("getConfig").invoke(spigot);
            Method getBoolean = config.getClass().getMethod("getBoolean", String.class, boolean.class);
            return Boolean.TRUE.equals(getBoolean.invoke(config, "settings.bungeecord", false));
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static YamlConfiguration loadYaml(File file) throws Exception {
        try (InputStreamReader r = new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8)) {
            return YamlConfiguration.loadConfiguration(r);
        }
    }
}
