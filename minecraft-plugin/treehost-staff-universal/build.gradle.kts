plugins {
    java
}

val treehostVersion: String by project

dependencies {
    implementation(project(":treehost-staff-core"))
    implementation(project(":treehost-staff-bukkit"))
    implementation(project(":treehost-staff-bungee"))
    implementation(project(":treehost-staff-velocity"))
    implementation(project(":treehost-staff-modded"))
    implementation(project(":treehost-staff-vanilla"))
}

tasks.withType<ProcessResources>().configureEach {
    filesMatching(listOf("plugin.yml", "bungee.yml", "velocity-plugin.json", "fabric.mod.json", "META-INF/mods.toml", "META-INF/neoforge.mods.toml")) {
        expand("project_version" to treehostVersion)
    }
}

tasks.named<Jar>("jar") {
    archiveFileName.set("TreeHostStaff.jar")
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE

    manifest {
        attributes(
            "Multi-Release" to "true",
            "Implementation-Title" to "TreeHostStaff",
            "Implementation-Version" to treehostVersion,
            "Premain-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Agent-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Main-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Can-Redefine-Classes" to "false",
            "Can-Retransform-Classes" to "false"
        )
    }

    // Java 8 compatible root bytecode + resources for 1.8 - 26.4+
    from(project(":treehost-staff-core").sourceSets.main.get().output)
    from(project(":treehost-staff-bukkit").sourceSets.main.get().output)
    from(project(":treehost-staff-bungee").sourceSets.main.get().output)
    from(project(":treehost-staff-modded").sourceSets.main.get().output)
    from(project(":treehost-staff-vanilla").sourceSets.main.get().output)

    // Velocity plugin resources at root + Java 17 bytecode isolated cleanly in META-INF/versions/17
    from(project(":treehost-staff-velocity").sourceSets.main.get().resources)
    into("META-INF/versions/17") {
        from(project(":treehost-staff-core").sourceSets["java17"].output)
        from(project(":treehost-staff-velocity").sourceSets.main.get().output.classesDirs)
    }
    into("META-INF/versions/21") {
        from(project(":treehost-staff-core").sourceSets["java21"].output)
    }
    into("META-INF/versions/25") {
        from(project(":treehost-staff-core").sourceSets["java25"].output)
    }
}
