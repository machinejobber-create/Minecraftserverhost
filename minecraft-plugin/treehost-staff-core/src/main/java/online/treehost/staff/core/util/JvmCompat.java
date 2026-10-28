package online.treehost.staff.core.util;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Java 8 base runtime helper. Multi-release JAR overrides in META-INF/versions/17, 21, and 25
 * upgrade async execution cleanly without breaking Java 8 (MC 1.8 / Forge 1.12.2).
 */
public final class JvmCompat {

    private JvmCompat() {}

    public static ExecutorService newAsyncExecutor(final String prefix) {
        final AtomicInteger id = new AtomicInteger(1);
        return Executors.newFixedThreadPool(4, new ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, prefix + "-" + id.getAndIncrement());
                t.setDaemon(true);
                return t;
            }
        });
    }

    public static ScheduledExecutorService newScheduler(final String threadName) {
        return Executors.newScheduledThreadPool(2, new ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, threadName);
                t.setDaemon(true);
                return t;
            }
        });
    }

    public static String runtimeCapability() {
        return "Java 8+ ThreadPool";
    }
}
