plugins {
    java
    `java-library`
}

val treehostVersion: String by project

allprojects {
    group = "online.treehost.staff"
    version = treehostVersion

    repositories {
        mavenCentral()
        maven("https://repo.papermc.io/repository/maven-public/")
        maven("https://hub.spigotmc.org/nexus/content/repositories/snapshots/")
        maven("https://oss.sonatype.org/content/repositories/snapshots/")
        maven("https://maven.fabricmc.net/")
    }
}

subprojects {
    apply(plugin = "java")
    apply(plugin = "java-library")

    tasks.withType<JavaCompile>().configureEach {
        options.encoding = "UTF-8"
    }

    tasks.withType<ProcessResources>().configureEach {
        filesMatching(listOf(
            "plugin.yml",
            "bungee.yml",
            "velocity-plugin.json",
            "fabric.mod.json",
            "META-INF/mods.toml",
            "META-INF/neoforge.mods.toml"
        )) {
            expand("project_version" to treehostVersion)
        }
    }
}

// Java 8 bytecode floor modules (MC 1.8 - 26.4+, Bungee/Waterfall, Forge 1.12.2, Vanilla Agent)
configure(listOf(
    project(":treehost-staff-core"),
    project(":treehost-staff-bukkit"),
    project(":treehost-staff-bungee"),
    project(":treehost-staff-modded"),
    project(":treehost-staff-vanilla")
)) {
    java {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    tasks.named<JavaCompile>("compileJava") {
        options.release.set(8)
    }
}

// Java 17 bytecode module (Velocity 3.x)
configure(listOf(project(":treehost-staff-velocity"))) {
    java {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    tasks.named<JavaCompile>("compileJava") {
        options.release.set(17)
    }
}

// Ensure each standalone platform module bundles treehost-staff-core (Multi-Release Java 8/17/21/25)
configure(listOf(
    project(":treehost-staff-bukkit"),
    project(":treehost-staff-bungee"),
    project(":treehost-staff-velocity"),
    project(":treehost-staff-modded"),
    project(":treehost-staff-vanilla")
)) {
    tasks.named<Jar>("jar") {
        duplicatesStrategy = DuplicatesStrategy.EXCLUDE
        manifest {
            attributes("Multi-Release" to "true")
        }
        from(project(":treehost-staff-core").sourceSets.main.get().output)
        into("META-INF/versions/17") {
            from(project(":treehost-staff-core").sourceSets["java17"].output)
        }
        into("META-INF/versions/21") {
            from(project(":treehost-staff-core").sourceSets["java21"].output)
        }
        into("META-INF/versions/25") {
            from(project(":treehost-staff-core").sourceSets["java25"].output)
        }
    }
}

tasks.register("packageAllPlugins") {
    group = "distribution"
    description = "Assembles the universal JAR and all self-contained platform JARs into output/"
    dependsOn(
        ":treehost-staff-universal:jar",
        ":treehost-staff-bukkit:jar",
        ":treehost-staff-bungee:jar",
        ":treehost-staff-velocity:jar",
        ":treehost-staff-modded:jar",
        ":treehost-staff-vanilla:jar"
    )
    doLast {
        val outDir = layout.projectDirectory.dir("output").asFile
        if (!outDir.exists()) outDir.mkdirs()

        fun copyJar(projectPath: String, targetName: String) {
            val src = project(projectPath).tasks.named<Jar>("jar").get().archiveFile.get().asFile
            src.copyTo(File(outDir, targetName), overwrite = true)
        }

        copyJar(":treehost-staff-universal", "TreeHostStaff.jar")
        copyJar(":treehost-staff-bukkit", "treehost-bukkit.jar")
        copyJar(":treehost-staff-bungee", "treehost-bungee.jar")
        copyJar(":treehost-staff-bungee", "treehost-waterfall.jar")
        copyJar(":treehost-staff-velocity", "treehost-velocity.jar")
        copyJar(":treehost-staff-modded", "treehost-fabric.jar")
        copyJar(":treehost-staff-modded", "treehost-forge.jar")
        copyJar(":treehost-staff-modded", "treehost-neoforge.jar")
        copyJar(":treehost-staff-vanilla", "treehost-vanilla.jar")
    }
}
