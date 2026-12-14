# VisualPaper

English | [日本語](README.md)

A desktop app for making Minecraft **Paper plugins** just by arranging blocks.
The interface is available in Japanese and English, and the generated plugin can be written in **Kotlin** or **Java**.

- Works with every Paper event (449 of them). In Japanese, each event has a hand-written explanation; in English, the Javadoc summary is shown
- Call any Paper API method, constant or constructor from a block
- Choose the target Paper version (1.21.4–1.21.11, 26.1.2, 26.2, 26.3; versions that use Java 21 or later. 1.21.9 is left out because 1.21.10 replaced it)
- Builds entirely inside the app (no Gradle needed). The JDK and libraries are downloaded only when needed, and ones already on your PC are reused, so you do not need to install Java
- Save and open projects as `.vpproj` files
- Windows / macOS / Linux (built with Tauri)

---

## 1. Getting started

### Requirements

| Tool | Used for |
| --- | --- |
| [Node.js](https://nodejs.org/) (LTS) and [pnpm](https://pnpm.io/) | Building the user interface |
| [Rust](https://www.rust-lang.org/tools/install) | Building the desktop app |
| Tauri prerequisites | On Windows, "Microsoft C++ Build Tools" and WebView2 (preinstalled on Windows 11). See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) |

### Run

```powershell
cd app
```

```powershell
pnpm install
```

```powershell
pnpm tauri dev
```

The first run takes a few minutes to compile Rust. Later runs are faster.

> To check the interface in a browser only, run `pnpm dev` and open http://localhost:1420.
> You can edit blocks and see the generated code, but "Export" and "Build" only work in the desktop app.

### Make an installer

```powershell
pnpm tauri build
```

Installers (`.msi` / `.exe` on Windows) are created in `app/src-tauri/target/release/bundle/`.
The Windows installers support English and Japanese. The `.exe` (NSIS) follows the OS language, and two `.msi` files are made, one per language (`_en-US` / `_ja-JP`).

### Publishing a release (automatic)

When a change under `app/` is pushed to `main`, GitHub Actions (`.github/workflows/release.yml`)
tags it automatically and publishes installers for Windows, macOS (Apple Silicon and Intel) and Linux to a GitHub Release.

- The tag is the previous release with the patch number increased by one (`v0.1.0` → `v0.1.1` → …). The very first release uses `version` in `tauri.conf.json`
- The app version is set from the tag automatically, so there is no need to edit `tauri.conf.json` just to raise the patch number
- The release is published only if every OS builds successfully. Otherwise it stays a draft and is rebuilt with the same number on the next push
- To raise the major or minor number, set `version` in `app/package.json`, `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml` (and `Cargo.lock`) to the new number (e.g. `0.2.0`) and push. If it is newer than the latest tag, that number (`v0.2.0`) is released, and numbering continues from it
- You can also push a tag by hand to release that version

```powershell
git tag v1.0.0
```

```powershell
git push origin v1.0.0
```

- Because of Windows `.msi`, tags must be numbers only, like `v1.2.3`
- You can also run "Release" manually from the Actions tab on GitHub (leave the tag empty to number it automatically)

---

## 2. The screen

```
┌──────────────────────────────────────────────────────────────┐
│ [MyPlugin 1.0.0 · Paper 26.3 ⚙]  [Templates][config.yml][Show Kotlin][Export][Build][View ▾] │
├────────┬────────────┬──────────────────────────┬───────────────┤
│ Pages   │ Toolbox      │ Workspace (where blocks go)  │ Generated code  │
│ + outline│ (categories) │                            │ (when shown)    │
├────────┴────────────┴──────────────────────────┴───────────────┤
│ Build log                                                      │
└──────────────────────────────────────────────────────────────┘
```

### Project settings

The **plugin name button (⚙)** at the top left sets everything that goes into plugin.yml.
On the first launch it opens as "Create a new plugin". The resulting plugin.yml is shown on the right.

| Field | Meaning |
| --- | --- |
| Plugin name | `name` in `plugin.yml` and the jar file name (letters, digits, _ and -) |
| Version | The plugin version |
| Paper version | The target Paper version. Changing it reloads the blocks with that version's API |
| Language | Output language (Kotlin / Java). You can switch with the same blocks |
| Package | Package name (e.g. `net.azisaba.myplugin`). The last part follows the plugin name |
| Description, authors, website | `description` / `author` (or `authors` when comma-separated) / `website` |
| Loading (only when needed) | Load timing (`load`), log prefix (`prefix`), `depend` / `softdepend` / `loadbefore` |

Problems are shown in red under each field, and the settings cannot be saved until they are fixed.

### Moving around the workspace

| Action | Result |
| --- | --- |
| Two-finger scroll / mouse wheel | Move the view (Shift + wheel to move sideways) |
| Pinch / Ctrl + wheel | Zoom around the fingers (pointer) |
| Drag an empty area | Move the view |

### Theme and language

**View ▾** at the top right switches the theme (System, Light or Dark; System follows the OS) and the display language (日本語 / English).
The language starts with your OS language, and the page reloads when you change it.
The language applies to the interface, blocks, build log, template texts and comments in the generated code. In English, API descriptions show the English Javadoc summary.
Both settings are stored separately from the project.

Your work is saved automatically and restored the next time you open the app.

### New version notice

At startup the desktop app checks the latest GitHub release, and if a newer version exists it shows a green button in the top bar (e.g. "v0.2.1 is out").
Clicking it opens the release page; download the installer and run it to update. Click × to stop being notified about that version.
Nothing is shown when you are offline.

### Project files (save / open)

From **File ▾** at the top left you can save the project to a `.vpproj` file or open a saved one.
Use it to move work to another PC, keep backups, or switch between several plugins.

| Menu | Shortcut | What it does |
| --- | --- | --- |
| New project | | Create an empty project (project settings open first) |
| Open… | Ctrl+O | Open a `.vpproj` |
| Save | Ctrl+S | Overwrite the current file (asks for a location if there is none yet) |
| Save as… | Ctrl+Shift+S | Save as a different file |

While there are changes not saved to the file, the window title starts with "●".
Choosing "Open" or "New project" in that state asks for confirmation first.
A `.vpproj` file is JSON containing the project settings, the Paper version, the blocks of every page and the variables.

### Pages (for larger projects)

**Pages** on the left let you split blocks into pages by feature (e.g. "Join/leave", "Commands", "Protection").

- **+ Add** adds a page. Double-click a name to rename it, drag to reorder, × to delete
- Under each page, an **outline** of its events and commands is shown. Click one to jump to the block
- Use the search box at the top to find events and commands
- Right-click a block → "Move to another page…" moves it, together with the blocks connected below it, to another page
- Variables are shared by all pages. Building combines all pages into one plugin

### Templates

**Templates** at the top (or the button in the middle of an empty page) places a small working plugin.
It goes on the current page if that page is empty, otherwise on a new page. Edit it to suit your needs.

| Template | What it uses |
| --- | --- |
| Register no-drop worlds with a command | config.yml, adding/removing list items, Tab completion, registering permissions (close to a real plugin) |
| Reuse logic with functions | defining functions, arguments, returning a result, calling functions |
| Greet players who join | events, joining text |
| Stop item dropping in a specific world | if …, permission checks, cancelling events |
| Stop breaking and placing blocks without permission | the same logic in two events |
| Heal with a /heal command | checking whether the sender is a player, "as Player" |
| Post an announcement periodically | on enable, repeat every … seconds |
| Command with an argument (starter) | command arguments, stop here |

---

## 3. Making a plugin

### ① Place a "When" block

From **When** in the toolbox, place a block where your logic starts.

| Block | Runs |
| --- | --- |
| When event ▼ | When the chosen event happens (e.g. When event ▼ PlayerJoinEvent) |
| When command / … runs | When that command is used |
| When the plugin is enabled | At server start and similar |
| When the plugin is disabled | At server shutdown and similar |

### ② Choose an event

Click **▼** on the event block to open the event picker.

- Search in English or Japanese (e.g. "Break", "PlayerJoin")
- The right side shows the event's **description** and whether it is **cancellable**
- Old (deprecated) events appear when "Show deprecated" is checked

"priority" sets the order relative to other plugins that use the same event,
and "skip if already cancelled" skips your logic when another plugin cancelled the event (click ✔ yes / ✕ no to toggle).

### ③ Put logic inside

Empty slots on blocks show a hint like "▼ choose recipient (a player, …)".
Click it to see what fits there (e.g. this event → getPlayer).

Connect what you want to do inside the event block.

**Events & commands** category

| Block | Description |
| --- | --- |
| this event | The event happening now. Connect it to "→ ▼" to get the player, block and so on |
| event: cancel | Makes the action not happen (the block does not break, etc.) |
| command sender | Who ran the command (a player or the console) |
| command argument # … / number of command arguments | For `/give steve 3`, #1 is `steve` |
| suggest … | Used in the command's "Tab suggestions". Narrows to entries starting with what is typed |
| online player names / world names | Lists for suggestions and the like |
| stop here | Skip the rest |

The command block has **permission** (empty = anyone) and **Tab suggestions** fields.
In the suggestions field, look at "number of command arguments" to show subcommands for the first argument, player names for the second, and so on.

**Config & permissions** category

| Block | Description |
| --- | --- |
| config … value as ▼ | Read from config.yml. Types: text, integer, decimal, true / false, text list |
| set config … to … / save config file | Change config.yml and save it |
| reload config file | Apply a config.yml edited by hand |
| register permission … | Write a permission into plugin.yml (description and default holders). Place it anywhere |

Write the initial contents of config.yml with the **config.yml** button at the top (then `plugins/<name>/config.yml` is created on the first start).

The **Lists** category has empty list, comma-separated list, add, remove, contains and item #.
To change a list read from the config, put it in a variable, then use "add" → "set config … to …" → "save config file".

**Paper API** category (blocks that can call anything)

| Block | Description |
| --- | --- |
| … → ▼ | Call a method on a value (get something / do something). ▼ lists the methods the connected value has |
| class ▼ → ▼ | Static methods and constants (e.g. `Material` → `DIAMOND`) |
| new ▼ | Constructors (e.g. new `ItemStack`) |
| … as ▼ / … is a ▼ ? | Type conversion and checks (e.g. check that the command sender is a player, then use it as a player) |

When you choose a method with parameters, slots for them are added to the block.
Each slot shows its type, and blocks of the wrong type do not connect.

**Messages & server** category

| Block | Description |
| --- | --- |
| send to … message … | Send a chat message to a player or other audience |
| broadcast … | Send to everyone online |
| styled text | Colored text in MiniMessage format such as `<green>` |
| log to console … | Write to the server log (handy for checking behavior) |
| server / this plugin | Values for the whole server and your plugin |

**Timers** category

| Block | Description |
| --- | --- |
| after … seconds | Wait, then run once |
| every … seconds repeat (first after … seconds) | Repeat at a fixed interval |
| stop this repeat | Use inside a repeat |

**Functions** category

To use the same logic in several places, give it a name (it becomes a Kotlin or Java method).
Definitions and calls may be on different pages. Renaming a function or argument updates the calls too.

| Block | Description |
| --- | --- |
| define function … | Name the logic. "+ add argument" adds values to pass (name and type), and "returns" sets the result type |
| call function ▼ | Call the function. Argument slots are added automatically |
| result of function ▼ | Call a function that returns a value and use the result |
| argument ▼ | A value passed to the function (use inside the definition) |
| return … | Return the result and end (use inside the definition) |

**Logic, Loops, Math, Text, Lists and Variables** are the usual programming blocks.
Variables are shared by the whole plugin (e.g. counting players who joined).
In the **Kotlin** category (**Java** when the output is Java) you can write code directly (advanced).
Code blocks for the other language are not used, and the block shows a warning.

### ④ Check the generated code

**Show Kotlin** (**Show Java** for Java) shows the `PluginMain.kt` (`PluginMain.java`) generated from the blocks, updated live.

### ⑤ Build

Press **Build**. The log below shows the progress and the location of the finished jar.

- The app builds by itself (no Gradle). Java is compiled with `javac` and Kotlin with the Kotlin compiler, then packed into a jar
- The first build downloads what is needed (a JDK, libraries such as paper-api, the Kotlin compiler), so it takes a few minutes
- Downloaded files stay in the app data folder and are reused (you can even build without an internet connection)
- Files already on your PC are reused instead of downloading
  - JDK: one from `JAVA_HOME` or the PATH, if it is at least the Java version that Paper needs
  - Libraries: from the Maven (`~/.m2/repository`) or Gradle (`~/.gradle/caches`) caches
- Later builds take a few seconds to a few dozen seconds
- Put the jar into the server's `plugins` folder and it runs

**Export** writes a complete Gradle project (with `build.gradle.kts`) without building and opens the folder.
Use it to continue by hand in IntelliJ IDEA or similar.

---

## 4. Example: greet players who join

(The same thing is available from **Templates** → "Greet players who join")

1. Place **When** → "When event ▼"
2. Press ▼, search "Join" and choose **PlayerJoinEvent**
3. Put **Messages & server** → "send to … message …" inside
4. Click "▼ choose recipient (a player, …)" and choose **this event → getPlayer**
5. Write `<green>Welcome!` as the message
6. **Build**, then put the jar on your server

Generated Kotlin (excerpt):

```kotlin
@EventHandler(priority = EventPriority.NORMAL, ignoreCancelled = false)
fun onPlayerJoinEvent1(event: org.bukkit.event.player.PlayerJoinEvent) {
    event.getPlayer().sendMessage(toComponent("<green>Welcome!"))
}
```

---

## 5. Where files are stored

| What | Where |
| --- | --- |
| Exported projects | `projects/<plugin name>/` in the app data folder |
| Built jars | `output/` in that folder |
| Downloaded JDK | `jdk/` in the app data folder |
| Downloaded libraries and Kotlin compiler | `maven/` in the app data folder (same layout as a local Maven repository) |
| Saved projects (`.vpproj`) | Wherever you chose when saving |

App data folder:

- Windows: `%APPDATA%\dev.visualpaper.app`
- macOS: `~/Library/Application Support/dev.visualpaper.app`
- Linux: `~/.local/share/dev.visualpaper.app`

---

## 6. About the generated plugin

- The language is Kotlin or Java ("Language" in the project settings), and building happens in the app (projects written by "Export" come with a Gradle Kotlin DSL `build.gradle.kts`)
- The Java version follows Paper automatically (1.21.x → Java 21, 26.x → Java 25)
- For Kotlin, the standard library is not bundled in the jar; the server downloads it at startup through `libraries:` in `plugin.yml` (keeping the jar small)
- For Java, methods that throw checked exceptions (`throws IOException` and so on) are called through `unchecked(...)`, which rethrows them as `RuntimeException`
- Commands are registered with Paper's `registerCommand`, so they do not need to be listed in `plugin.yml`

---

## 7. For developers

### Folder layout

```
app/
  src/
    blocks/      Block definitions and the toolbox
    generator/   Kotlin / Java code generation and Gradle project generation
    api/         Loading Paper API data and type conversion
    i18n/
      locales/   Interface texts (ja.ts is the source; en.ts and other languages follow its shape)
      ja/        Japanese translations of the API (events.json / classes.json / methods.json)
    ui/          Pickers and dialogs
  public/api/    Paper API data (per version)
  src-tauri/     Desktop part (Rust): export, project files, fetching the JDK and libraries, building
    src/builder.rs  Preparing the JDK, running javac / the Kotlin compiler, making the jar
    src/maven.rs    Maven dependency resolution (parent poms, BOMs, exclusions, cache reuse)
    src/i18n.rs     Language of the build log and errors
tools/api-extractor/  Tool that produces the Paper API data
docs/DESIGN.md        Design notes (Japanese)
```

### Adding a Paper version

Run the extractor with JDK 25 or later. It creates `app/public/api/<version>.json.gz` and adds it to `index.json`.

```powershell
java tools/api-extractor/Extractor.java 26.4 app/public/api
```

Downloaded jars are stored in `tools/api-extractor/cache/` (not committed).

### Adding an interface language

1. Copy `app/src/i18n/locales/ja.ts` to `<lang>.ts` and translate every text (its type is `Messages`; a missing text is a compile error)
2. Add the language to `UI_LANGS` in `app/src/i18n/locale.ts` and to the table in `app/src/i18n/messages.ts`
3. Add Blockly's translation of its standard blocks (`blockly/msg/<lang>`) to `app/src/i18n/blocklyMsg.ts`
4. The build log (Rust side) is shown in English for every language other than Japanese

### Adding or fixing Japanese API translations

Edit the JSON files in `app/src/i18n/ja/`. Keys are fully qualified class names.

```json
"org.bukkit.event.player.PlayerJoinEvent": {
  "name": "プレイヤーが参加したとき",
  "desc": "プレイヤーがサーバーに入り、ワールドに出現したときに起きる。…"
}
```

Events, classes and methods without a translation show the English Javadoc summary.
A method translation also applies to subtypes (the translation of `CommandSender#getName()` is used for `Player`'s `getName` too).
These translations are only used when the interface is in Japanese.
