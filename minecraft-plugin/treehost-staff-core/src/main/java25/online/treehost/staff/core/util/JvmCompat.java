package online.treehost.staff.core.util;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;

/**
 * Java 25 multi-release JvmCompat implementation for Minecraft 26.4+ LTS runtimes.
 */
public final class JvmCompat {

    private JvmCompat() {}

    public static ExecutorService newAsyncExecutor(String prefix) {
        return Executors.newThreadPerTaskExecutor(
                Thread.ofVirtual().name(prefix + "-", 1).factory()
        );
    }

    public static ScheduledExecutorService newScheduler(String threadName) {
        return Executors.newScheduledThreadPool(2, Thread.ofPlatform().daemon(true).name(threadName, 0).factory());
    }

    public static String runtimeCapability() {
        return "Java 25+ Virtual Threads";
    }
}
