package online.treehost.staff.core.report;

import online.treehost.staff.core.json.JsonCodec;
import online.treehost.staff.core.model.ReportReason;
import online.treehost.staff.core.model.RosterSnapshot;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Handles /report and /reportreply submissions matching Tree Host POST /api/game-reports
 * and POST /api/game-reports/respond with 10-line chat context capture and 60s cooldowns.
 */
public class ReportClient {

    public static final class ReportSubmissionResult {
        private final boolean ok;
        private final String number;
        private final int openCount;
        private final String error;

        public ReportSubmissionResult(boolean ok, String number, int openCount, String error) {
            this.ok = ok;
            this.number = number != null ? number : "";
            this.openCount = openCount;
            this.error = error != null ? error : "";
        }

        public boolean isOk() { return ok; }
        public String getNumber() { return number; }
        public int getOpenCount() { return openCount; }
        public String getError() { return error; }
    }

    private final Map<String, Deque<String>> recentChat = new ConcurrentHashMap<String, Deque<String>>();
    private final Map<String, Long> reporterCooldowns = new ConcurrentHashMap<String, Long>();

    public void recordChatLine(String playerName, String message, int maxLines) {
        if (playerName == null || message == null) return;
        String clean = message.replaceAll("[\\u0000-\\u001f]", "").trim();
        if (clean.isEmpty()) return;
        if (clean.length() > 200) clean = clean.substring(0, 200);
        int limit = Math.max(1, Math.min(20, maxLines));

        String key = playerName.trim().toLowerCase(Locale.ROOT);
        Deque<String> deque = recentChat.get(key);
        if (deque == null) {
            deque = new ArrayDeque<String>();
            Deque<String> existing = recentChat.putIfAbsent(key, deque);
            if (existing != null) deque = existing;
        }
        synchronized (deque) {
            deque.addLast(clean);
            while (deque.size() > limit) {
                deque.removeFirst();
            }
        }
    }

    public List<String> getRecentChat(String playerName, int maxLines) {
        if (playerName == null) return new ArrayList<String>();
        Deque<String> deque = recentChat.get(playerName.trim().toLowerCase(Locale.ROOT));
        if (deque == null) return new ArrayList<String>();
        synchronized (deque) {
            List<String> copy = new ArrayList<String>(deque);
            if (copy.size() > maxLines) {
                return new ArrayList<String>(copy.subList(copy.size() - maxLines, copy.size()));
            }
            return copy;
        }
    }

    public int getRemainingCooldownSeconds(String reporterName, int cooldownSeconds, long nowMillis) {
        if (reporterName == null) return 0;
        Long prev = reporterCooldowns.get(reporterName.trim().toLowerCase(Locale.ROOT));
        if (prev == null) return 0;
        long elapsedMs = nowMillis - prev.longValue();
        long waitMs = (cooldownSeconds * 1000L) - elapsedMs;
        return waitMs > 0 ? (int) Math.ceil(waitMs / 1000.0) : 0;
    }

    public Map<String, Object> buildReportPayload(String token,
                                                  String reporter,
                                                  String reporterUuid,
                                                  String accused,
                                                  String accusedUuid,
                                                  ReportReason reason,
                                                  String note,
                                                  String world,
                                                  int maxContextLines) {
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("token", token != null ? token : "");
        body.put("reporter", reporter != null ? reporter : "");
        body.put("reporterUuid", reporterUuid != null ? reporterUuid : "");
        body.put("accused", accused != null ? accused : "");
        body.put("accusedUuid", accusedUuid != null ? accusedUuid : "");
        body.put("reason", (reason != null ? reason : ReportReason.OTHER).getKey());
        String cleanNote = note != null ? note.trim() : "";
        if (cleanNote.length() > 400) cleanNote = cleanNote.substring(0, 400);
        body.put("note", cleanNote);
        body.put("world", world != null ? world : "");
        body.put("context", getRecentChat(accused, maxContextLines));
        return body;
    }

    public ReportSubmissionResult submitReport(RosterSnapshot snapshot,
                                               String reportUrl,
                                               String reportToken,
                                               String reporter,
                                               String reporterUuid,
                                               String accused,
                                               String accusedUuid,
                                               ReportReason reason,
                                               String note,
                                               String world) {
        int cooldownSec = snapshot != null ? snapshot.getReportCooldownSeconds() : 60;
        long now = System.currentTimeMillis();
        int remaining = getRemainingCooldownSeconds(reporter, cooldownSec, now);
        if (remaining > 0) {
            return new ReportSubmissionResult(false, "", 0, "Wait " + remaining + "s before reporting again.");
        }
        if (reportToken == null || reportToken.trim().isEmpty()) {
            return new ReportSubmissionResult(false, "", 0, "Reports are not configured for this server.");
        }
        String endpoint = (reportUrl != null && !reportUrl.trim().isEmpty())
                ? reportUrl.trim()
                : (snapshot != null ? snapshot.getReportEndpoint() : RosterSnapshot.DEFAULT_REPORT_URL);
        int maxCtx = snapshot != null ? snapshot.getMaxContextLines() : 10;

        Map<String, Object> payload = buildReportPayload(
                reportToken.trim(), reporter, reporterUuid, accused, accusedUuid, reason, note, world, maxCtx);

        ReportSubmissionResult result = postJson(endpoint, reportToken.trim(), JsonCodec.stringify(payload));
        if (result.isOk() && reporter != null) {
            reporterCooldowns.put(reporter.trim().toLowerCase(Locale.ROOT), Long.valueOf(now));
        }
        return result;
    }

    public ReportSubmissionResult submitReply(RosterSnapshot snapshot,
                                              String respondUrl,
                                              String reportToken,
                                              String number,
                                              String playerName,
                                              String contact,
                                              String message) {
        if (reportToken == null || reportToken.trim().isEmpty()) {
            return new ReportSubmissionResult(false, "", 0, "Reports are not configured for this server.");
        }
        String endpoint = (respondUrl != null && !respondUrl.trim().isEmpty())
                ? respondUrl.trim()
                : (snapshot != null ? snapshot.getRespondEndpoint() : RosterSnapshot.DEFAULT_RESPOND_URL);

        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("token", reportToken.trim());
        payload.put("number", number != null ? number.trim() : "");
        payload.put("player", playerName != null ? playerName.trim() : "");
        payload.put("contact", contact != null ? contact.trim() : "");
        payload.put("message", message != null ? message.trim() : "");

        return postJson(endpoint, reportToken.trim(), JsonCodec.stringify(payload));
    }

    private ReportSubmissionResult postJson(String endpoint, String token, String jsonBody) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("X-Report-Token", token);
            conn.setRequestProperty("User-Agent", "TreeHostStaff/2.0");

            byte[] bytes = jsonBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
                os.flush();
            }

            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            String resp = stream != null ? readAll(stream) : "";
            if (code >= 200 && code < 300) {
                Map<String, Object> parsed = JsonCodec.parseObject(resp);
                return new ReportSubmissionResult(
                        JsonCodec.asBoolean(parsed, "ok", true),
                        JsonCodec.asString(parsed, "number", ""),
                        JsonCodec.asInt(parsed, "openOnThem", 0),
                        ""
                );
            }
            String errMsg = "HTTP " + code;
            try {
                Map<String, Object> parsed = JsonCodec.parseObject(resp);
                String m = JsonCodec.asString(parsed, "error", JsonCodec.asString(parsed, "message", ""));
                if (!m.isEmpty()) errMsg = m;
            } catch (Throwable ignored) {}
            return new ReportSubmissionResult(false, "", 0, errMsg);
        } catch (Throwable t) {
            return new ReportSubmissionResult(false, "", 0, t.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
