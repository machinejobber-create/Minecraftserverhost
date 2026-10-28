dependencies {
    api(project(":treehost-staff-core"))
}

tasks.named<Jar>("jar") {
    manifest {
        attributes(
            "Premain-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Agent-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Main-Class" to "online.treehost.staff.vanilla.TreeHostVanillaAgent",
            "Can-Redefine-Classes" to "false",
            "Can-Retransform-Classes" to "false"
        )
    }
}
