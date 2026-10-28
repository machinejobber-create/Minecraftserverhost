package online.treehost.staff.bukkit;

import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.plugin.Plugin;

import java.lang.reflect.Method;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Reflection-based Folia RegionScheduler / GlobalRegionScheduler / AsyncScheduler / EntityScheduler
 * dispatcher with automatic fallback to classic BukkitScheduler for Paper, Purpur, Spigot, and CraftBukkit.
 */
public final class FoliaSchedulerBridge {

    private final Plugin plugin;
    private final boolean folia;

    public FoliaSchedulerBridge(Plugin plugin) {
        this.plugin = plugin;
        this.folia = detectFolia();
    }

    public static boolean detectFolia() {
        try {
            Class.forName("io.papermc.paper.threadedregions.RegionizedServer");
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public boolean isFolia() {
        return folia;
    }

    public void runGlobal(final Runnable task) {
        if (task == null || plugin == null) return;
        if (folia) {
            try {
                Object globalScheduler = Bukkit.getServer().getClass().getMethod("getGlobalRegionScheduler").invoke(Bukkit.getServer());
                Method runMethod = globalScheduler.getClass().getMethod("run", Plugin.class, Consumer.class);
                runMethod.invoke(globalScheduler, plugin, new Consumer<Object>() {
                    @Override
                    public void accept(Object t) {
                        task.run();
                    }
                });
                return;
            } catch (Throwable ignored) {}
        }
        Bukkit.getScheduler().runTask(plugin, task);
    }

    public void runGlobalRepeating(final Runnable task, long delayTicks, long periodTicks) {
        if (task == null || plugin == null) return;
        if (folia) {
            try {
                Object globalScheduler = Bukkit.getServer().getClass().getMethod("getGlobalRegionScheduler").invoke(Bukkit.getServer());
                Method runAtFixedRate = globalScheduler.getClass().getMethod("runAtFixedRate", Plugin.class, Consumer.class, long.class, long.class);
                runAtFixedRate.invoke(globalScheduler, plugin, new Consumer<Object>() {
                    @Override
                    public void accept(Object t) {
                        task.run();
                    }
                }, Math.max(1L, delayTicks), Math.max(1L, periodTicks));
                return;
            } catch (Throwable ignored) {}
        }
        Bukkit.getScheduler().runTaskTimer(plugin, task, Math.max(1L, delayTicks), Math.max(1L, periodTicks));
    }

    public void runAsync(final Runnable task) {
        if (task == null || plugin == null) return;
        if (folia) {
            try {
                Object asyncScheduler = Bukkit.getServer().getClass().getMethod("getAsyncScheduler").invoke(Bukkit.getServer());
                Method runNow = asyncScheduler.getClass().getMethod("runNow", Plugin.class, Consumer.class);
                runNow.invoke(asyncScheduler, plugin, new Consumer<Object>() {
                    @Override
                    public void accept(Object t) {
                        task.run();
                    }
                });
                return;
            } catch (Throwable ignored) {}
        }
        Bukkit.getScheduler().runTaskAsynchronously(plugin, task);
    }

    public void runAsyncRepeatingSeconds(final Runnable task, long delaySeconds, long periodSeconds) {
        if (task == null || plugin == null) return;
        if (folia) {
            try {
                Object asyncScheduler = Bukkit.getServer().getClass().getMethod("getAsyncScheduler").invoke(Bukkit.getServer());
                Method runAtFixedRate = asyncScheduler.getClass().getMethod(
                        "runAtFixedRate", Plugin.class, Consumer.class, long.class, long.class, TimeUnit.class);
                runAtFixedRate.invoke(asyncScheduler, plugin, new Consumer<Object>() {
                    @Override
                    public void accept(Object t) {
                        task.run();
                    }
                }, Math.max(1L, delaySeconds), Math.max(1L, periodSeconds), TimeUnit.SECONDS);
                return;
            } catch (Throwable ignored) {}
        }
        Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, task, Math.max(1L, delaySeconds * 20L), Math.max(1L, periodSeconds * 20L));
    }

    public void runForPlayer(Player player, final Runnable task) {
        if (task == null || plugin == null) return;
        if (folia && player != null) {
            try {
                Object entityScheduler = player.getClass().getMethod("getScheduler").invoke(player);
                Method runMethod = entityScheduler.getClass().getMethod("run", Plugin.class, Consumer.class, Runnable.class);
                runMethod.invoke(entityScheduler, plugin, new Consumer<Object>() {
                    @Override
                    public void accept(Object t) {
                        task.run();
                    }
                }, null);
                return;
            } catch (Throwable ignored) {}
        }
        runGlobal(task);
    }
}
