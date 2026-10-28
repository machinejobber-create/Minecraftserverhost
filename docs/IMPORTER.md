# Import detection

`src/importer.js` implements detection only. It does not create a server, expose an
API route, install software, scan plugins, or change an uploaded archive. The upload
route is described below; the dashboard flow remains separate work.

```js
const { detectImport } = require('./src/importer');
const result = await detectImport('/trusted/staging/upload.zip');
```

Pass a trusted staging path, never a path supplied directly by a customer or a live
server directory. Future upload integration must enforce plan disk limits, use the
existing safe file helpers, extract safely, and scan plugins and mods separately.

The result contains:

| Field | Meaning |
| --- | --- |
| `root` | One enclosing folder, or `.` for a top-level server/world |
| `type` | `paper`, `purpur`, `spigot`, `bukkit`, `fabric`, `forge`, `neoforge`, `vanilla`, `velocity`, `bungeecord`, or `null` |
| `version` | Minecraft release version or `null`; never the loader or plugin version |
| `worlds` | Every `level.dat` location relative to `root`, its `dataVersion`, and its detected `version` |
| `warnings` | Missing, unreadable, or conflicting evidence requiring customer confirmation |

Type detection uses Forge/NeoForge library paths, Fabric markers, proxy config,
and top-level server JAR manifests. A plugins directory establishes only the
Bukkit family; it cannot distinguish Paper, Purpur, or Spigot. Aternos world
downloads can lack software evidence, so their type can legitimately be `null`.
Filenames containing a version number are not version evidence.

Minecraft versions come first from gzipped Java NBT `Data.DataVersion`, using exact
release mappings, then `Data.Version.Name` for releases not in that table. The table
uses [PrismarineJS minecraft-data](https://github.com/PrismarineJS/minecraft-data/blob/master/data/pc/common/protocolVersions.json).
If worlds provide no version, the detector reads server JAR `version.json`, including
JARs bundled under `META-INF/versions/`. Different world versions return `null`;
a world/JAR mismatch keeps the world version and adds a warning. Callers must show
warnings and let the customer confirm before creating a server. Snapshot versions
and unknown data versions are not guessed.

The archive reader selects metadata without extracting region files. It checks
directory boundaries, selected local headers, sizes, and CRCs. It rejects unsafe
paths, duplicate paths, symlinks, encrypted archives, split archives, and ZIP64.
Individual metadata entries and expanded NBT are limited to 2 MiB, server JARs to
128 MiB, and selected uncompressed ZIP content to 256 MiB per detection. The last
limit can be lowered with `maxMetadataBytes`. Central directories are limited to
16 MiB. Nested NBT depth and list processing are bounded. This is not a full archive
integrity check or a replacement for `extractZip` or `scanJar` before installation.

## Importing: POST /api/servers/import

The zip is the request body. The query holds `subscriptionId`, `eula=1` and optionally `name`, `type`, `version`,
`build`, `onlineMode=0` and `host` (`aternos`, `minehut`, `apex`, `shockbyte`, `bisect`, `pc`).

- **Limit:** the plan's `diskGb`, checked from `Content-Length`, while uploading, and on the unpacked size.
- **Can't tell what it is:** 422 with `code: NEEDS_CHOICE` and `detected`, and no server. Send it again with `type` and
  `version`. A Bukkit-family result with no server jar becomes Paper.
- **Older version:** 409 if the chosen version is older than the world.
- **Success:** the zip is unpacked before the server is created, so a bad zip makes no server. The answer returns the new
  server straight away. Once its clean install ends, `src/import-files.js` brings the files in and a backup labelled
  "Imported from ..." is taken. The server can't start until then.

**Kept:** everything not listed below, including worlds, plugins, mods, configs and the whitelist, ops and ban lists.
`server.properties` loses `server-port` and `server-ip`.
**Dropped:** top-level jars, scripts and logs, `libraries`, `versions`, `cache`, `logs`, `crash-reports`, `eula.txt`,
`user_jvm_args.txt` and dotfiles. World locks and links anywhere are removed. Jars with known malware become
`.jar.disabled` and are listed in the console.

**Limits today:** zips over 4 GB (ZIP64) are refused by `detectImport` and `extractZip`. The backup covers what backups
always cover: the worlds and the plugin or mod folder, not every setting.

### The dashboard's two steps

"Move my server here" in the create window uses these, so nothing is made until the customer has seen what was found:

1. `POST /api/servers/import/inspect?subscriptionId=` with the zip as the body. It applies the same limits, unpacks the zip,
   checks its jars, and answers `{ token, detected }`. `detected` adds sizes, plugin and mod counts, whether the whitelist
   is on, and any disabled jars. No server yet.
2. `POST /api/servers/import/:token/confirm` with `{ type, version, name, host, eula }` makes the server. If it's refused,
   the upload stays, so the customer can choose again without uploading again.

`DELETE /api/servers/import/:token` throws an upload away. A token only works for the account that uploaded it. Each account
has one waiting upload, a new one replaces it, and it's deleted after 30 minutes. Waiting uploads are lost on a restart.

Run the real test, which downloads Minecraft, with `node test/import.e2e.js <data folder>`.

## Validation

Run `node --test test/importer.test.js`, `npm run check`, and `npm run test:unit`.
Tests generate small ZIP/JAR/NBT fixtures in temporary directories and remove them
afterward. They do not contain actual host exports or player data.

Real-export acceptance remains required: use sanitized downloads from Aternos,
a Paper server, and a Fabric server. Do not commit customer files, authentication
settings, or player data. For each local export, inspect the result with:

```sh
node -e "require('./src/importer').detectImport(process.argv[1]).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1})" /path/to/export.zip
```

Check the version against the source server, verify Paper/Fabric types when software
metadata is included, and verify all world paths, including separate Nether/End
folders. Expect an unknown type for a world-only export with no software evidence.
Record the source software/version, sanitized layout, expected result, and actual
result in the PR. Generated fixtures do not replace this acceptance check.
