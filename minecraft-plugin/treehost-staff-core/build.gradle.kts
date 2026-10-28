val java17SourceSet = sourceSets.create("java17") {
    java.srcDir("src/main/java17")
    compileClasspath += sourceSets.main.get().output
}

val java21SourceSet = sourceSets.create("java21") {
    java.srcDir("src/main/java21")
    compileClasspath += sourceSets.main.get().output
}

val java25SourceSet = sourceSets.create("java25") {
    java.srcDir("src/main/java25")
    compileClasspath += sourceSets.main.get().output
}

tasks.named<JavaCompile>(java17SourceSet.compileJavaTaskName) {
    options.release.set(17)
}

tasks.named<JavaCompile>(java21SourceSet.compileJavaTaskName) {
    options.release.set(21)
}

tasks.named<JavaCompile>(java25SourceSet.compileJavaTaskName) {
    options.release.set(25)
}

tasks.named<Jar>("jar") {
    manifest {
        attributes("Multi-Release" to "true")
    }
    into("META-INF/versions/17") {
        from(java17SourceSet.output)
    }
    into("META-INF/versions/21") {
        from(java21SourceSet.output)
    }
    into("META-INF/versions/25") {
        from(java25SourceSet.output)
    }
}
