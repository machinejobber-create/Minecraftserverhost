package online.treehost.staff.core.util;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Translates ampersand (&), hex (&#RRGGBB), section (§) codes, and 2-second creator badges
 * consistently across legacy 1.8 servers, 1.16+ hex servers, and MiniMessage proxies.
 */
public final class ColorCodec {

    private static final Pattern HEX_PATTERN = Pattern.compile("&#([0-9a-fA-F]{6})");
    private static final String[] RAINBOW = {"\u00a7c", "\u00a76", "\u00a7e", "\u00a7a", "\u00a7b", "\u00a79", "\u00a7d"};

    private ColorCodec() {}

    public static String translateSection(String raw, boolean allowHex) {
        if (raw == null) return "";
        String s = raw;
        if (allowHex) {
            Matcher m = HEX_PATTERN.matcher(s);
            StringBuffer sb = new StringBuffer();
            while (m.find()) {
                String hex = m.group(1).toLowerCase(Locale.ROOT);
                StringBuilder replacement = new StringBuilder("\u00a7x");
                for (int i = 0; i < hex.length(); i++) {
                    replacement.append('\u00a7').append(hex.charAt(i));
                }
                m.appendReplacement(sb, Matcher.quoteReplacement(replacement.toString()));
            }
            m.appendTail(sb);
            s = sb.toString();
        } else {
            s = HEX_PATTERN.matcher(s).replaceAll("\u00a7f");
        }
        return s.replace('&', '\u00a7');
    }

    public static String formatCreatorBadge(String label, long nowMillis) {
        String cleanLabel = label != null ? label.trim() : "Creator";
        String lower = cleanLabel.toLowerCase(Locale.ROOT);
        int step = (int) ((nowMillis / 2000L) & 0x7FFFFFFFL);
        String color;
        if ("youtuber".equals(lower)) {
            color = (step % 2 == 0) ? "\u00a7c" : "\u00a74";
        } else if ("streamer".equals(lower)) {
            color = (step % 2 == 0) ? "\u00a7d" : "\u00a75";
        } else if ("tiktoker".equals(lower)) {
            color = (step % 2 == 0) ? "\u00a7b" : "\u00a7c";
        } else if ("creator".equals(lower)) {
            color = (step % 2 == 0) ? "\u00a7a" : "\u00a72";
        } else {
            color = RAINBOW[step % RAINBOW.length];
        }
        return color + "\u00a7lTH | " + cleanLabel.toUpperCase(Locale.ROOT) + " \u00a7r";
    }

    public static byte[] hexToBytes(String hex) {
        if (hex == null || hex.length() != 40) return null;
        try {
            byte[] out = new byte[20];
            for (int i = 0; i < 20; i++) {
                out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
            }
            return out;
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
