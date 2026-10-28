package online.treehost.staff.core.util;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;

/**
 * Java 21 multi-release JvmCompat implementation using Virtual Threads for I/O tasks.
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
        return "Java 21+ Virtual Threads";
    }
}
