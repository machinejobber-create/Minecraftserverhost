val loaderStubs = sourceSets.create("loaderStubs") {
    java.srcDir("src/loaderStubs/java")
}

dependencies {
    api(project(":treehost-staff-core"))
    compileOnly(loaderStubs.output)
    compileOnly("net.fabricmc:fabric-loader:0.15.11")
}

tasks.named<JavaCompile>(loaderStubs.compileJavaTaskName) {
    options.release.set(8)
}

tasks.named<Jar>("jar") {
    exclude("net/minecraftforge/**")
    exclude("net/neoforged/**")
}
