package online.treehost.staff.bukkit;

import online.treehost.staff.core.TreeHostCoreEngine;
import online.treehost.staff.core.model.CreatorEntry;
import online.treehost.staff.core.model.ReportReason;
import online.treehost.staff.core.model.RosterSnapshot;
import online.treehost.staff.core.model.StaffEntry;
import online.treehost.staff.core.report.ReportClient;
import online.treehost.staff.core.util.Messages;
import org.bukkit.Bukkit;
import org.bukkit.GameMode;
import org.bukkit.Material;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.entity.Player;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.plugin.Plugin;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Handles /thstaff, /sc, /thvanish, /thnick, /thcreator, /thinfo, /report, /reportreply,
 * and interactive inventory GUIs for staff tools, personal preferences, and /report submission.
 */
public class BukkitStaffGui implements CommandExecutor, TabCompleter {

    public static final String MAIN_MENU_TITLE = "\u00a78Tree Host Staff Tools";
    public static final String PREFS_MENU_TITLE = "\u00a78Tree Host Personal Settings";
    public static final String TELEPORT_MENU_TITLE = "\u00a78Tree Host Teleporter";
    public static final String INV_LIST_MENU_TITLE = "\u00a78Tree Host Inventory Inspector";
    // Read-only copy of a player inventory is shown in a chest GUI titled "\u00a78Inspecting <name>".
    public static final String INV_COPY_TITLE_PREFIX = "\u00a78Inspecting ";
    public static final String REPORT_TARGET_TITLE = "\u00a78Select Player to Report";
    public static final String REPORT_REASON_TITLE = "\u00a78Select Report Reason";

    public static final class PendingReport {
        public final String accusedName;
        public final String accusedUuid;
        public final ReportReason reason;
        public final String world;

        public PendingReport(String accusedName, String accusedUuid, ReportReason reason, String world) {
            this.accusedName = accusedName;
            this.accusedUuid = accusedUuid;
            this.reason = reason;
            this.world = world;
        }
    }

    private final Plugin plugin;
    private final TreeHostCoreEngine engine;
    private final FoliaSchedulerBridge scheduler;
    private final BukkitReflectionBridge bridge;
    private final Map<UUID, String> pendingReportTarget = new ConcurrentHashMap<UUID, String>();
    private final Map<UUID, PendingReport> awaitingNote = new ConcurrentHashMap<UUID, PendingReport>();

    public BukkitStaffGui(Plugin plugin,
                          TreeHostCoreEngine engine,
                          FoliaSchedulerBridge scheduler,
                          BukkitReflectionBridge bridge) {
        this.plugin = plugin;
        this.engine = engine;
        this.scheduler = scheduler;
        this.bridge = bridge;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        String cmd = command.getName().toLowerCase(Locale.ROOT);
        if ("report".equals(cmd)) {
            return handleReportCommand(sender, args);
        }
        if ("reportreply".equals(cmd)) {
            return handleReportReplyCommand(sender, args);
        }
        if ("thcreator".equals(cmd)) {
            return handleCreatorCommand(sender, args);
        }
        if ("thnick".equals(cmd)) {
            return handleNickCommand(sender, args);
        }

        // Remaining commands require verified staff (or console for /sc and /thinfo)
        if ("sc".equals(cmd) || "thchat".equals(cmd)) {
            return handleStaffChat(sender, args);
        }
        if ("thinfo".equals(cmd)) {
            return handleInfo(sender);
        }

        if (!(sender instanceof Player)) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cPlayers only.");
            return true;
        }
        Player player = (Player) sender;
        if (!engine.isVerifiedStaff(player.getUniqueId(), player.getName())) {
            player.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
            return true;
        }

        if ("thvanish".equals(cmd)) {
            toggleVanishFor(player);
            return true;
        }
        if ("thstaff".equals(cmd)) {
            openMainMenu(player);
            return true;
        }
        return true;
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (sender instanceof Player) {
            Player p = (Player) sender;
            String cmd = command.getName().toLowerCase(Locale.ROOT);
            if (!"report".equals(cmd) && !"reportreply".equals(cmd) && !"thcreator".equals(cmd)) {
                if (!engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                    return Collections.emptyList();
                }
            }
        }
        if ("thcreator".equalsIgnoreCase(command.getName()) && args.length == 1) {
            return Arrays.asList("nick", "reset", "vanish", "fly");
        }
        if (args.length == 1 && ("report".equalsIgnoreCase(command.getName()) || "thnick".equalsIgnoreCase(command.getName()))) {
            List<String> names = new ArrayList<String>();
            for (Player online : Bukkit.getOnlinePlayers()) names.add(online.getName());
            return names;
        }
        return Collections.emptyList();
    }

    public boolean consumePendingReportNote(final Player reporter, final String message) {
        final PendingReport pending = awaitingNote.remove(reporter.getUniqueId());
        if (pending == null) return false;

        if ("cancel".equalsIgnoreCase(message.trim())) {
            reporter.sendMessage(Messages.PREFIX + "\u00a7eReport cancelled.");
            return true;
        }

        final String note = "-".equals(message.trim()) ? "" : message.trim();
        final String token = engine.getEffectiveReportToken();
        final String reportUrl = engine.getEffectiveReportUrl();
        final RosterSnapshot snap = engine.getSnapshot();
        final String reporterName = reporter.getName();
        final String reporterUuid = reporter.getUniqueId().toString();

        reporter.sendMessage(Messages.PREFIX + "\u00a77Submitting report...");
        engine.submitAsync(new Runnable() {
            @Override
            public void run() {
                final ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReport(
                        snap, reportUrl, token,
                        reporterName, reporterUuid,
                        pending.accusedName, pending.accusedUuid,
                        pending.reason, note, pending.world
                );
                scheduler.runForPlayer(reporter, new Runnable() {
                    @Override
                    public void run() {
                        if (res.isOk()) {
                            reporter.sendMessage(Messages.PREFIX + "\u00a7aReport submitted (" + res.getNumber() + "). Thank you.");
                        } else {
                            reporter.sendMessage(Messages.PREFIX + "\u00a7cCould not submit report: " + res.getError());
                        }
                    }
                });
            }
        });
        return true;
    }

    public void openMainMenu(Player player) {
        Inventory inv = Bukkit.createInventory(null, 27, MAIN_MENU_TITLE);
        boolean vanished = engine.isVanished(player.getUniqueId());
        boolean scOn = engine.isStaffChatToggled(player.getUniqueId());
        long maxMb = Runtime.getRuntime().maxMemory() / (1024 * 1024);
        long usedMb = (Runtime.getRuntime().totalMemory() - Runtime.getRuntime().freeMemory()) / (1024 * 1024);

        inv.setItem(10, item(vanished ? Material.EMERALD : Material.REDSTONE,
                vanished ? "\u00a7aVanish: ON" : "\u00a7cVanish: OFF",
                "\u00a77Hide from non-staff players"));
        inv.setItem(11, item(Material.COMPASS,
                "\u00a7eGamemode: \u00a7f" + player.getGameMode().name(),
                "\u00a77Click to cycle Survival / Creative / Spectator"));
        inv.setItem(12, item(Material.PAPER,
                "\u00a7bServer Health",
                "\u00a77TPS: \u00a7f" + bridge.readTpsDisplay(),
                "\u00a77Memory: \u00a7f" + usedMb + "MB / " + maxMb + "MB",
                "\u00a77Players: \u00a7f" + Bukkit.getOnlinePlayers().size()));
        inv.setItem(13, item(scOn ? Material.WRITABLE_BOOK : Material.BOOK,
                scOn ? "\u00a7aStaff Chat: ON" : "\u00a77Staff Chat: OFF",
                "\u00a77Toggle automatic /sc routing"));
        inv.setItem(14, item(Material.ENDER_PEARL,
                "\u00a7dPlayer Teleporter",
                "\u00a77Teleport to any online player"));
        inv.setItem(15, item(Material.CHEST,
                "\u00a76Inventory Inspector",
                "\u00a77Inspect a player's inventory"));
        inv.setItem(16, item(Material.REDSTONE_TORCH,
                "\u00a7aPersonal Settings",
                "\u00a77Syncs to website via prefs-out.txt"));
        inv.setItem(22, item(Material.PAINTING,
                "\u00a7bSend Staff Resource Pack",
                "\u00a77Prompts Tree Host staff HUD pack"));
        player.openInventory(inv);
    }

    public void openPrefsMenu(Player player) {
        StaffEntry entry = engine.findStaff(player.getUniqueId(), player.getName());
        if (entry == null) return;
        Inventory inv = Bukkit.createInventory(null, 27, PREFS_MENU_TITLE);
        inv.setItem(10, toggleItem("Announce on Join", entry.isAnnounceOnJoin()));
        inv.setItem(11, toggleItem("Overhead Badge", entry.isBadgeAboveHead()));
        inv.setItem(12, toggleItem("Auto OP", entry.isAutoOp()));
        inv.setItem(13, toggleItem("Glow Outline", entry.isGlowOutline()));
        inv.setItem(14, toggleItem("Hide Nametag", entry.isHideName()));
        inv.setItem(15, toggleItem("Tab List Tag", entry.isTabTag()));
        inv.setItem(22, item(Material.BARRIER, "\u00a7cBack", "\u00a77Return to Staff Tools"));
        player.openInventory(inv);
    }

    public void openPlayerListMenu(Player player, String title) {
        Inventory inv = Bukkit.createInventory(null, 54, title);
        int idx = 0;
        for (Player target : Bukkit.getOnlinePlayers()) {
            if (idx >= 53) break;
            if (REPORT_TARGET_TITLE.equals(title) && target.equals(player)) continue;
            Material icon = resolveMat("PLAYER_HEAD", "SKULL_ITEM", Material.PAPER);
            inv.setItem(idx++, item(icon, "\u00a7e" + target.getName(), "\u00a77World: \u00a7f" + target.getWorld().getName()));
        }
        inv.setItem(53, item(Material.BARRIER, "\u00a7cClose"));
        player.openInventory(inv);
    }

    public void openReportReasonMenu(Player reporter, String accusedName) {
        pendingReportTarget.put(reporter.getUniqueId(), accusedName);
        Inventory inv = Bukkit.createInventory(null, 27, REPORT_REASON_TITLE);
        ReportReason[] reasons = ReportReason.values();
        int[] slots = {10, 11, 12, 13, 14, 15, 16};
        for (int i = 0; i < reasons.length && i < slots.length; i++) {
            inv.setItem(slots[i], item(Material.PAPER, "\u00a7c" + reasons[i].getLabel(), "\u00a78Key: " + reasons[i].getKey()));
        }
        playerBackOrClose(inv);
        reporter.openInventory(inv);
    }

    public void handleInventoryClick(Player player, String title, int rawSlot, ItemStack clicked) {
        if (clicked == null || clicked.getType() == Material.AIR) return;
        String display = clicked.hasItemMeta() && clicked.getItemMeta().hasDisplayName()
                ? BukkitReflectionBridge.stripChatColor(clicked.getItemMeta().getDisplayName()) : "";

        if (MAIN_MENU_TITLE.equals(title)) {
            switch (rawSlot) {
                case 10:
                    toggleVanishFor(player);
                    openMainMenu(player);
                    break;
                case 11:
                    cycleGameMode(player);
                    openMainMenu(player);
                    break;
                case 13:
                    boolean nextSc = engine.toggleStaffChat(player.getUniqueId());
                    player.sendMessage(Messages.PREFIX + (nextSc ? "\u00a7aStaff chat enabled." : "\u00a7eStaff chat disabled."));
                    openMainMenu(player);
                    break;
                case 14:
                    openPlayerListMenu(player, TELEPORT_MENU_TITLE);
                    break;
                case 15:
                    openPlayerListMenu(player, INV_LIST_MENU_TITLE);
                    break;
                case 16:
                    openPrefsMenu(player);
                    break;
                case 22:
                    bridge.sendResourcePackSafe(player, engine.getSnapshot().getPackUrl(), engine.getSnapshot().getPackSha1());
                    player.closeInventory();
                    break;
                default:
                    break;
            }
        } else if (PREFS_MENU_TITLE.equals(title)) {
            StaffEntry entry = engine.findStaff(player.getUniqueId(), player.getName());
            if (entry == null) {
                player.closeInventory();
                return;
            }
            if (rawSlot == 22) {
                openMainMenu(player);
                return;
            }
            String prefKey = null;
            boolean nextVal = false;
            if (rawSlot == 10) { prefKey = "announce"; nextVal = !entry.isAnnounceOnJoin(); }
            else if (rawSlot == 11) { prefKey = "badge"; nextVal = !entry.isBadgeAboveHead(); }
            else if (rawSlot == 12) { prefKey = "autoOp"; nextVal = !entry.isAutoOp(); }
            else if (rawSlot == 13) { prefKey = "glow"; nextVal = !entry.isGlowOutline(); }
            else if (rawSlot == 14) { prefKey = "hideName"; nextVal = !entry.isHideName(); }
            else if (rawSlot == 15) { prefKey = "tabTag"; nextVal = !entry.isTabTag(); }

            if (prefKey != null) {
                engine.getLocalFiles().appendPrefOutbox(player.getName(), prefKey, nextVal);
                player.sendMessage(Messages.PREFIX + "\u00a7aPreference '\u00a7e" + prefKey + "\u00a7a' queued (" + (nextVal ? "on" : "off") + ").");
                openPrefsMenu(player);
            }
        } else if (TELEPORT_MENU_TITLE.equals(title)) {
            if (rawSlot == 53) { openMainMenu(player); return; }
            Player target = Bukkit.getPlayerExact(display);
            if (target != null && target.isOnline()) {
                player.closeInventory();
                player.teleport(target.getLocation());
                player.sendMessage(Messages.PREFIX + "\u00a7aTeleported to \u00a7e" + target.getName() + "\u00a7a.");
            }
        } else if (INV_LIST_MENU_TITLE.equals(title)) {
            if (rawSlot == 53) { openMainMenu(player); return; }
            Player target = Bukkit.getPlayerExact(display);
            if (target != null && target.isOnline()) {
                openInventoryCopy(player, target);
            }
        } else if (title.startsWith(INV_COPY_TITLE_PREFIX)) {
            // Read-only inspection view: clicks are cancelled by the listener, nothing to do here.
        } else if (REPORT_TARGET_TITLE.equals(title)) {
            if (rawSlot == 53) { player.closeInventory(); return; }
            if (!display.isEmpty()) {
                openReportReasonMenu(player, display);
            }
        } else if (REPORT_REASON_TITLE.equals(title)) {
            if (rawSlot == 22) { player.closeInventory(); return; }
            ReportReason[] reasons = ReportReason.values();
            int idx = rawSlot - 10;
            if (idx >= 0 && idx < reasons.length) {
                String accused = pendingReportTarget.remove(player.getUniqueId());
                if (accused == null) { player.closeInventory(); return; }
                Player accusedPlayer = Bukkit.getPlayerExact(accused);
                String accusedUuid = accusedPlayer != null ? accusedPlayer.getUniqueId().toString() : "";
                String worldName = player.getWorld() != null ? player.getWorld().getName() : "world";
                awaitingNote.put(player.getUniqueId(), new PendingReport(accused, accusedUuid, reasons[idx], worldName));
                player.closeInventory();
                player.sendMessage(Messages.PREFIX + "\u00a7eType a brief note for reporting \u00a7f" + accused
                        + "\u00a7e (type \u00a7f-\u00a7e for no note, or \u00a7ccancel\u00a7e):");
            }
        }
    }

    /** Opens a read-only snapshot of the target's inventory. The live inventory is never exposed,
     *  so staff can't take, move or delete a player's items through the inspector. */
    public void openInventoryCopy(Player viewer, Player target) {
        List<ItemStack> items = new ArrayList<ItemStack>();
        for (ItemStack it : target.getInventory().getStorageContents()) if (it != null && it.getType() != Material.AIR) items.add(it);
        for (ItemStack it : target.getInventory().getArmorContents()) if (it != null && it.getType() != Material.AIR) items.add(it);
        ItemStack offhand = target.getInventory().getItemInOffHand();
        if (offhand != null && offhand.getType() != Material.AIR) items.add(offhand);

        int slots = Math.max(9, Math.min(54, ((items.size() + 8) / 9) * 9));
        Inventory inv = Bukkit.createInventory(null, slots, INV_COPY_TITLE_PREFIX + target.getName());
        for (int i = 0; i < items.size() && i < slots; i++) {
            inv.setItem(i, items.get(i).clone());
        }
        viewer.openInventory(inv);
    }

    public void toggleVanishFor(Player player) {
        boolean nowVanished = engine.toggleVanish(player.getUniqueId());
        for (Player other : Bukkit.getOnlinePlayers()) {
            if (other.equals(player)) continue;
            if (!engine.isVerifiedStaff(other.getUniqueId(), other.getName())) {
                if (nowVanished) bridge.hidePlayer(plugin, other, player);
                else bridge.showPlayer(plugin, other, player);
            }
        }
        if (nowVanished) {
            bridge.removeOverheadBadge(player.getUniqueId());
        }
        player.sendMessage(Messages.PREFIX + (nowVanished ? "\u00a7aYou are now vanished." : "\u00a7eYou are now visible."));
    }

    private boolean handleStaffChat(CommandSender sender, String[] args) {
        boolean isStaffSender = !(sender instanceof Player)
                || engine.isVerifiedStaff(((Player) sender).getUniqueId(), sender.getName());
        if (!isStaffSender) {
            sender.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
            return true;
        }
        if (args.length == 0 && sender instanceof Player) {
            boolean next = engine.toggleStaffChat(((Player) sender).getUniqueId());
            sender.sendMessage(Messages.PREFIX + (next ? "\u00a7aStaff chat mode enabled." : "\u00a7eStaff chat mode disabled."));
            return true;
        }
        if (args.length == 0) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cUsage: /sc <message>");
            return true;
        }
        broadcastStaffChat(sender.getName(), joinArgs(args, 0));
        return true;
    }

    public void broadcastStaffChat(String senderName, String msg) {
        String formatted = Messages.SC_PREFIX + senderName + ": \u00a7f" + msg;
        Bukkit.getConsoleSender().sendMessage("[TH StaffChat] " + senderName + ": " + msg);
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
                p.sendMessage(formatted);
            }
        }
    }

    private boolean handleNickCommand(CommandSender sender, String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cPlayers only.");
            return true;
        }
        Player p = (Player) sender;
        if (!engine.isVerifiedStaff(p.getUniqueId(), p.getName())) {
            p.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
            return true;
        }
        if (args.length == 0 || "off".equalsIgnoreCase(args[0]) || "reset".equalsIgnoreCase(args[0])) {
            engine.getLocalFiles().setNick(p.getName(), null);
            p.setDisplayName(p.getName());
            p.setPlayerListName(p.getName());
            p.sendMessage(Messages.PREFIX + "\u00a7eNickname cleared; staff visuals restored.");
            return true;
        }
        engine.getLocalFiles().setNick(p.getName(), args[0]);
        String nick = engine.getLocalFiles().getNick(p.getName());
        p.setDisplayName(nick);
        p.setPlayerListName(nick);
        bridge.removeOverheadBadge(p.getUniqueId());
        bridge.setGlowingSafe(p, false);
        p.sendMessage(Messages.PREFIX + "\u00a7aDisguised as \u00a7f" + nick + "\u00a7a (staff badges hidden).");
        return true;
    }

    private boolean handleCreatorCommand(CommandSender sender, String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cPlayers only.");
            return true;
        }
        Player p = (Player) sender;
        Optional<CreatorEntry> creatorOpt = engine.verifyCreator(p.getName());
        boolean isStaff = engine.isVerifiedStaff(p.getUniqueId(), p.getName());
        if (!creatorOpt.isPresent() && !isStaff) {
            p.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
            return true;
        }
        if (args.length == 0) {
            p.sendMessage(Messages.PREFIX + "\u00a7eUsage: /thcreator <nick <name>|reset|vanish|fly>");
            return true;
        }
        String sub = args[0].toLowerCase(Locale.ROOT);
        CreatorEntry creator = creatorOpt.orElse(null);
        if ("reset".equals(sub)) {
            engine.getLocalFiles().setNick(p.getName(), null);
            p.setDisplayName(p.getName());
            p.setPlayerListName(p.getName());
            p.sendMessage(Messages.PREFIX + "\u00a7eCreator disguise reset.");
        } else if ("nick".equals(sub) && args.length >= 2) {
            if (!isStaff && (creator == null || !creator.canNick())) {
                p.sendMessage(Messages.PREFIX + "\u00a7cYou do not have the creator.nick perk.");
                return true;
            }
            engine.getLocalFiles().setNick(p.getName(), args[1]);
            String nick = engine.getLocalFiles().getNick(p.getName());
            p.setDisplayName(nick);
            p.setPlayerListName(nick);
            bridge.removeOverheadBadge(p.getUniqueId());
            p.sendMessage(Messages.PREFIX + "\u00a7aNick set to \u00a7f" + nick + "\u00a7a.");
        } else if ("vanish".equals(sub)) {
            if (!isStaff && (creator == null || !creator.canVanish())) {
                p.sendMessage(Messages.PREFIX + "\u00a7cYou do not have the creator.vanish perk.");
                return true;
            }
            toggleVanishFor(p);
        } else if ("fly".equals(sub)) {
            if (!isStaff && (creator == null || !creator.canFly())) {
                p.sendMessage(Messages.PREFIX + "\u00a7cYou do not have the creator.fly perk.");
                return true;
            }
            boolean active = engine.toggleCreatorFly(p.getUniqueId());
            p.setAllowFlight(active);
            p.setFlying(active);
            p.sendMessage(Messages.PREFIX + (active ? "\u00a7aFlight enabled." : "\u00a7eFlight disabled."));
        }
        return true;
    }

    private boolean handleInfo(CommandSender sender) {
        if (sender instanceof Player && !engine.isVerifiedStaff(((Player) sender).getUniqueId(), sender.getName())) {
            sender.sendMessage(Messages.VANILLA_UNKNOWN_COMMAND);
            return true;
        }
        sender.sendMessage(Messages.PREFIX + "\u00a7e" + engine.getSyncSummaryLine());
        return true;
    }

    private boolean handleReportCommand(CommandSender sender, String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cPlayers only.");
            return true;
        }
        Player reporter = (Player) sender;
        if (args.length == 0) {
            openPlayerListMenu(reporter, REPORT_TARGET_TITLE);
            return true;
        }
        if (args[0].equalsIgnoreCase(reporter.getName())) {
            reporter.sendMessage(Messages.PREFIX + "\u00a7cYou cannot report yourself.");
            return true;
        }
        openReportReasonMenu(reporter, args[0]);
        return true;
    }

    private boolean handleReportReplyCommand(CommandSender sender, final String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage(Messages.PREFIX + "\u00a7cPlayers only.");
            return true;
        }
        final Player player = (Player) sender;
        if (args.length < 2) {
            player.sendMessage(Messages.PREFIX + "\u00a7eUsage: /reportreply <GR-number> <message>");
            return true;
        }
        final String number = args[0];
        final String msg = joinArgs(args, 1);
        final String token = engine.getEffectiveReportToken();
        final String respondUrl = engine.getSnapshot().getRespondEndpoint();
        final RosterSnapshot snap = engine.getSnapshot();

        engine.submitAsync(new Runnable() {
            @Override
            public void run() {
                final ReportClient.ReportSubmissionResult res = engine.getReportClient().submitReply(
                        snap, respondUrl, token, number, player.getName(), "", msg);
                scheduler.runForPlayer(player, new Runnable() {
                    @Override
                    public void run() {
                        if (res.isOk()) {
                            player.sendMessage(Messages.PREFIX + "\u00a7aResponse recorded for " + res.getNumber() + ".");
                        } else {
                            player.sendMessage(Messages.PREFIX + "\u00a7cFailed to submit reply: " + res.getError());
                        }
                    }
                });
            }
        });
        return true;
    }

    private void cycleGameMode(Player player) {
        GameMode next = GameMode.SURVIVAL;
        if (player.getGameMode() == GameMode.SURVIVAL) next = GameMode.CREATIVE;
        else if (player.getGameMode() == GameMode.CREATIVE) next = GameMode.SPECTATOR;
        player.setGameMode(next);
    }

    private static ItemStack toggleItem(String label, boolean on) {
        return item(on ? Material.EMERALD : Material.REDSTONE,
                (on ? "\u00a7a" : "\u00a7c") + label + ": " + (on ? "ON" : "OFF"),
                "\u00a77Click to toggle");
    }

    private static ItemStack item(Material mat, String name, String... lore) {
        ItemStack stack = new ItemStack(mat != null ? mat : Material.PAPER, 1);
        ItemMeta meta = stack.getItemMeta();
        if (meta != null) {
            meta.setDisplayName(name);
            if (lore != null && lore.length > 0) meta.setLore(Arrays.asList(lore));
            stack.setItemMeta(meta);
        }
        return stack;
    }

    private static void playerBackOrClose(Inventory inv) {
        inv.setItem(22, item(Material.BARRIER, "\u00a7cCancel"));
    }

    private static Material resolveMat(String modern, String legacy, Material fallback) {
        try { return Material.valueOf(modern); } catch (Throwable ignored) {}
        try { return Material.valueOf(legacy); } catch (Throwable ignored) {}
        return fallback;
    }

    private static String joinArgs(String[] args, int start) {
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < args.length; i++) {
            if (i > start) sb.append(' ');
            sb.append(args[i]);
        }
        return sb.toString();
    }
}
