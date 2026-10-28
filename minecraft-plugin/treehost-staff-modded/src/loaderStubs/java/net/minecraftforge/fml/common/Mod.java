package net.minecraftforge.fml.common;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Compile-time stub matching both Forge 1.12.2 (modid/acceptableRemoteVersions) and 1.13+ (value) Mod annotations.
 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface Mod {
    String value() default "treehoststaff";
    String modid() default "treehoststaff";
    String name() default "TreeHostStaff";
    String version() default "2.0.0";
    String acceptableRemoteVersions() default "*";
}
