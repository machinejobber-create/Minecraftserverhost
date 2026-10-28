package online.treehost.staff.vanilla;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Zero-dependency Minecraft Source-RCON client over TCP for Vanilla Dedicated Server management.
 */
public final class RconClient {

    private static final int PACKET_COMMAND = 2;
    private static final int PACKET_LOGIN = 3;

    private final String host;
    private final int port;
    private final String password;
    private final AtomicInteger requestIds = new AtomicInteger(1);

    public RconClient(String host, int port, String password) {
        this.host = (host != null && !host.trim().isEmpty()) ? host.trim() : "127.0.0.1";
        this.port = port > 0 ? port : 25575;
        this.password = password != null ? password : "";
    }

    public String execute(String command) throws IOException {
        if (command == null || command.trim().isEmpty()) return "";
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 3000);
            socket.setSoTimeout(3000);
            DataOutputStream out = new DataOutputStream(socket.getOutputStream());
            DataInputStream in = new DataInputStream(socket.getInputStream());

            int loginId = requestIds.getAndIncrement();
            sendPacket(out, loginId, PACKET_LOGIN, password);
            Packet authReply = readPacket(in);
            if (authReply.id == -1) {
                throw new IOException("RCON authentication failed");
            }

            int cmdId = requestIds.getAndIncrement();
            sendPacket(out, cmdId, PACKET_COMMAND, command);
            Packet cmdReply = readPacket(in);
            return cmdReply.payload;
        }
    }

    private static void sendPacket(DataOutputStream out, int id, int type, String payload) throws IOException {
        byte[] data = payload.getBytes(StandardCharsets.UTF_8);
        int length = 4 + 4 + data.length + 2;
        ByteBuffer buf = ByteBuffer.allocate(4 + length).order(ByteOrder.LITTLE_ENDIAN);
        buf.putInt(length);
        buf.putInt(id);
        buf.putInt(type);
        buf.put(data);
        buf.put((byte) 0);
        buf.put((byte) 0);
        out.write(buf.array());
        out.flush();
    }

    private static Packet readPacket(DataInputStream in) throws IOException {
        byte[] lenBytes = new byte[4];
        in.readFully(lenBytes);
        int length = ByteBuffer.wrap(lenBytes).order(ByteOrder.LITTLE_ENDIAN).getInt();
        if (length < 10 || length > 65536) {
            throw new IOException("Invalid RCON packet length: " + length);
        }
        byte[] body = new byte[length];
        in.readFully(body);
        ByteBuffer buf = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
        int id = buf.getInt();
        int type = buf.getInt();
        int textLen = Math.max(0, length - 10);
        String payload = new String(body, 8, textLen, StandardCharsets.UTF_8);
        return new Packet(id, type, payload);
    }

    private static final class Packet {
        final int id;
        final int type;
        final String payload;

        Packet(int id, int type, String payload) {
            this.id = id;
            this.type = type;
            this.payload = payload;
        }
    }
}
