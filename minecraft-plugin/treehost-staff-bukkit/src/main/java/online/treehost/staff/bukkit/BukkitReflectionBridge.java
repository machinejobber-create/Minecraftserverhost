package online.treehost.staff.bukkit;

import online.treehost.staff.core.util.ColorCodec;
import org.bukkit.BanList;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Location;
import org.bukkit.entity.ArmorStand;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.plugin.Plugin;
import org.bukkit.scoreboard.Scoreboard;
import org.bukkit.scoreboard.Team;

import java.lang.reflect.Method;
import java.net.InetAddress;
import java.util.Collection;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Pure capability-reflective bridge covering Bukkit 1.8 through 26.4+ without hardcoded NMS versions:
 * - Overhead badges: TextDisplay (1.19.4+) -> invisible marker ArmorStand (1.8-1.19.3)
 * - BanList pardon: modern ProfileBanList / PlayerProfile (1.20.2-26.4+) -> legacy NAME/IP (1.8-1.20.1)
 * - Vanish: hidePlayer(Plugin, Player) / showPlayer(Plugin, Player) -> legacy 1-arg methods
 * - Reflective TPS & hover chat components with legacy ChatColor fallback
 */
public final class BukkitReflectionBridge {

    private final Map<UUID, Entity> overheadTags = new ConcurrentHashMap<UUID, Entity>();

    public static boolean isFoliaSafeBanPardonAvailable() {
        return true;
    }

    /**
     * Pardons a verified immune staff member from both NAME/PROFILE and IP ban lists across 1.8 - 26.4+.
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    public void pardonAllBans(UUID uuid, String username, InetAddress ip) {
        try {
            BanList nameList = Bukkit.getBanList(BanList.Type.NAME);
            if (nameList != null && username != null && nameList.isBanned(username)) {
                nameList.pardon(username);
            }
        } catch (Throwable ignored) {}

        // 1.20.2+ - 26.4+ ProfileBanList via Server.getBanList(BanList.Type.PROFILE) & createProfile(uuid, name)
        if (uuid != null || username != null) {
            try {
                BanList.Type profileType = BanList.Type.valueOf("PROFILE");
                Object profileBanList = Bukkit.class.getMethod("getBanList", BanList.Type.class).invoke(null, profileType);
                if (profileBanList != null) {
                    Object profile = Bukkit.getServer().getClass()
                            .getMethod("createPlayerProfile", UUID.class, String.class)
                            .invoke(Bukkit.getServer(), uuid, username);
                    if (profile != null) {
                        Method isBanned = findMethod(profileBanList.getClass(), "isBanned", profile.getClass());
                        Method pardon = findMethod(profileBanList.getClass(), "pardon", profile.getClass());
                        if (isBanned != null && pardon != null) {
                            Object banned = isBanned.invoke(profileBanList, profile);
                            if (Boolean.TRUE.equals(banned)) {
                                pardon.invoke(profileBanList, profile);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
        }

        if (ip != null && ip.getHostAddress() != null) {
            try {
                BanList ipList = Bukkit.getBanList(BanList.Type.IP);
                if (ipList != null && ipList.isBanned(ip.getHostAddress())) {
                    ipList.pardon(ip.getHostAddress());
                }
            } catch (Throwable ignored) {}
        }
    }

    public void hidePlayer(Plugin plugin, Player observer, Player target) {
        if (observer == null || target == null || observer.equals(target)) return;
        try {
            Method m = Player.class.getMethod("hidePlayer", Plugin.class, Player.class);
            m.invoke(observer, plugin, target);
        } catch (Throwable ignored) {
            try {
                @SuppressWarnings("deprecation")
                Method legacy = Player.class.getMethod("hidePlayer", Player.class);
                legacy.invoke(observer, target);
            } catch (Throwable ignored2) {}
        }
    }

    public void showPlayer(Plugin plugin, Player observer, Player target) {
        if (observer == null || target == null || observer.equals(target)) return;
        try {
            Method m = Player.class.getMethod("showPlayer", Plugin.class, Player.class);
            m.invoke(observer, plugin, target);
        } catch (Throwable ignored) {
            try {
                @SuppressWarnings("deprecation")
                Method legacy = Player.class.getMethod("showPlayer", Player.class);
                legacy.invoke(observer, target);
            } catch (Throwable ignored2) {}
        }
    }

    public void setGlowingSafe(Player player, boolean glowing) {
        try {
            Method m = Player.class.getMethod("setGlowing", boolean.class);
            m.invoke(player, glowing);
        } catch (Throwable ignored) {}
    }

    public void applyScoreboardBadge(Player player, String prefix, String teamName, boolean hideNametag) {
        try {
            Scoreboard board = Bukkit.getScoreboardManager() != null ? Bukkit.getScoreboardManager().getMainScoreboard() : null;
            if (board == null) return;
            Team team = board.getTeam(teamName);
            if (team == null) {
                team = board.registerNewTeam(teamName);
            }
            if (prefix != null) {
                String safePrefix = prefix.length() > 16 ? prefix.substring(0, 16) : prefix;
                team.setPrefix(safePrefix);
            }
            if (hideNametag) {
                applyNametagNever(team);
            }
            if (!team.hasEntry(player.getName())) {
                team.addEntry(player.getName());
            }
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private void applyNametagNever(Team team) {
        try {
            Class<?> opt = Class.forName("org.bukkit.scoreboard.Team$Option");
            Class<?> status = Class.forName("org.bukkit.scoreboard.Team$OptionStatus");
            Object nameTagOpt = Enum.valueOf((Class<Enum>) opt, "NAME_TAG_VISIBILITY");
            Object never = Enum.valueOf((Class<Enum>) status, "NEVER");
            Team.class.getMethod("setOption", opt, status).invoke(team, nameTagOpt, never);
        } catch (Throwable t1) {
            try {
                Class<?> vis = Class.forName("org.bukkit.scoreboard.NameTagVisibility");
                Object never = Enum.valueOf((Class<Enum>) vis, "NEVER");
                Team.class.getMethod("setNameTagVisibility", vis).invoke(team, never);
            } catch (Throwable ignored) {}
        }
    }

    public void clearSavedTeams() {
        try {
            Scoreboard board = Bukkit.getScoreboardManager() != null ? Bukkit.getScoreboardManager().getMainScoreboard() : null;
            if (board == null) return;
            for (Team team : board.getTeams()) {
                if (team.getName().toLowerCase(Locale.ROOT).startsWith("th_")) {
                    team.unregister();
                }
            }
        } catch (Throwable ignored) {}
    }

    public void updateOverheadBadge(Player player, String badgeText) {
        if (player == null || !player.isOnline()) return;
        removeOverheadBadge(player.getUniqueId());
        if (badgeText == null || badgeText.trim().isEmpty()) return;

        try {
            Location loc = player.getLocation().add(0.0, 2.2, 0.0);
            Entity spawned = spawnTextDisplayOrArmorStand(loc, badgeText);
            if (spawned != null) {
                overheadTags.put(player.getUniqueId(), spawned);
                attachPassenger(player, spawned);
            }
        } catch (Throwable ignored) {}
    }

    private Entity spawnTextDisplayOrArmorStand(Location loc, String text) {
        try {
            EntityType textDisplayType = EntityType.valueOf("TEXT_DISPLAY");
            Entity entity = loc.getWorld().spawnEntity(loc, textDisplayType);
            entity.getClass().getMethod("setText", String.class).invoke(entity, text);
            try {
                Class<?> billboard = Class.forName("org.bukkit.entity.Display$Billboard");
                @SuppressWarnings({"unchecked", "rawtypes"})
                Object center = Enum.valueOf((Class<Enum>) billboard, "CENTER");
                entity.getClass().getMethod("setBillboard", billboard).invoke(entity, center);
            } catch (Throwable ignored) {}
            return entity;
        } catch (Throwable fallback) {
            ArmorStand stand = (ArmorStand) loc.getWorld().spawnEntity(loc, EntityType.ARMOR_STAND);
            stand.setVisible(false);
            stand.setGravity(false);
            stand.setSmall(true);
            try {
                stand.getClass().getMethod("setMarker", boolean.class).invoke(stand, true);
            } catch (Throwable ignored) {}
            stand.setCustomName(text);
            stand.setCustomNameVisible(true);
            return stand;
        }
    }

    private void attachPassenger(Player player, Entity passenger) {
        try {
            Player.class.getMethod("addPassenger", Entity.class).invoke(player, passenger);
        } catch (Throwable legacy) {
            try {
                @SuppressWarnings("deprecation")
                Method m = Player.class.getMethod("setPassenger", Entity.class);
                m.invoke(player, passenger);
            } catch (Throwable ignored) {}
        }
    }

    public void removeOverheadBadge(UUID uuid) {
        if (uuid == null) return;
        Entity existing = overheadTags.remove(uuid);
        if (existing != null) {
            try {
                existing.remove();
            } catch (Throwable ignored) {}
        }
    }

    public void removeAllOverheadBadges() {
        for (UUID id : overheadTags.keySet()) {
            removeOverheadBadge(id);
        }
    }

    public void sendResourcePackSafe(Player player, String url, String sha1Hex) {
        if (player == null || url == null || url.trim().isEmpty()) return;
        byte[] hash = ColorCodec.hexToBytes(sha1Hex);
        try {
            if (hash != null) {
                Method m = Player.class.getMethod("setResourcePack", String.class, byte[].class);
                m.invoke(player, url, hash);
                return;
            }
        } catch (Throwable ignored) {}
        try {
            Method m = Player.class.getMethod("setResourcePack", String.class);
            m.invoke(player, url);
        } catch (Throwable ignored) {}
    }

    public void sendHoverNotice(Player target, String visibleMessage, String hoverDetail) {
        if (target == null) return;
        try {
            Class<?> baseCompArr = Class.forName("[Lnet.md_5.bungee.api.chat.BaseComponent;");
            Class<?> textCompCls = Class.forName("net.md_5.bungee.api.chat.TextComponent");
            Class<?> hoverEventCls = Class.forName("net.md_5.bungee.api.chat.HoverEvent");
            Class<?> actionCls = Class.forName("net.md_5.bungee.api.chat.HoverEvent$Action");
            @SuppressWarnings({"unchecked", "rawtypes"})
            Object showText = Enum.valueOf((Class<Enum>) actionCls, "SHOW_TEXT");
            Object comp = textCompCls.getConstructor(String.class).newInstance(visibleMessage);
            Object hoverComp = textCompCls.getMethod("fromLegacyText", String.class).invoke(null, hoverDetail);
            Object hover = hoverEventCls.getConstructor(actionCls, baseCompArr).newInstance(showText, hoverComp);
            textCompCls.getMethod("setHoverEvent", hoverEventCls).invoke(comp, hover);
            Object spigot = Player.class.getMethod("spigot").invoke(target);
            spigot.getClass().getMethod("sendMessage", Class.forName("net.md_5.bungee.api.chat.BaseComponent")).invoke(spigot, comp);
            return;
        } catch (Throwable ignored) {}
        target.sendMessage(visibleMessage);
    }

    public String readTpsDisplay() {
        try {
            Method m = Bukkit.getServer().getClass().getMethod("getTPS");
            double[] tps = (double[]) m.invoke(Bukkit.getServer());
            if (tps != null && tps.length > 0) {
                return String.format(Locale.ROOT, "%.2f", Math.min(20.0, tps[0]));
            }
        } catch (Throwable ignored) {}
        return "n/a";
    }

    public void syncProfileIdentity(Player player, UUID expectedUuid, String expectedName) {
        if (player == null || expectedUuid == null || expectedName == null) return;
        try {
            Method getProfile = player.getClass().getMethod("getPlayerProfile");
            Object profile = getProfile.invoke(player);
            if (profile != null) {
                UUID actualId = (UUID) profile.getClass().getMethod("getId").invoke(profile);
                String actualName = (String) profile.getClass().getMethod("getName").invoke(profile);
                if (!expectedUuid.equals(actualId) || !expectedName.equals(actualName)) {
                    Object fresh = Bukkit.getServer().getClass()
                            .getMethod("createProfile", UUID.class, String.class)
                            .invoke(Bukkit.getServer(), expectedUuid, expectedName);
                    Object props = profile.getClass().getMethod("getProperties").invoke(profile);
                    fresh.getClass().getMethod("setProperties", Collection.class).invoke(fresh, props);
                    player.getClass().getMethod("setPlayerProfile", Class.forName("com.destroystokyo.paper.profile.PlayerProfile"))
                            .invoke(player, fresh);
                }
            }
        } catch (Throwable ignored) {}
    }

    public static String stripChatColor(String s) {
        return ChatColor.stripColor(s);
    }

    private static Method findMethod(Class<?> cls, String name, Class<?> paramType) {
        for (Method m : cls.getMethods()) {
            if (m.getName().equals(name) && m.getParameterCount() == 1
                    && m.getParameterTypes()[0].isAssignableFrom(paramType)) {
                return m;
            }
        }
        return null;
    }
}
