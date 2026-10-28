package online.treehost.staff.core.util;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Java 17 multi-release JvmCompat implementation.
 */
public final class JvmCompat {

    private JvmCompat() {}

    public static ExecutorService newAsyncExecutor(String prefix) {
        AtomicInteger id = new AtomicInteger(1);
        return Executors.newFixedThreadPool(4, r -> {
            Thread t = new Thread(r, prefix + "-" + id.getAndIncrement());
            t.setDaemon(true);
            return t;
        });
    }

    public static ScheduledExecutorService newScheduler(String threadName) {
        return Executors.newScheduledThreadPool(2, r -> {
            Thread t = new Thread(r, threadName);
            t.setDaemon(true);
            return t;
        });
    }

    public static String runtimeCapability() {
        return "Java 17+ Platform Executor";
    }
}
