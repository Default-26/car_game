package com.autoracer.game;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tiny LAN relay running inside the app so a phone (with its hotspot on) can host a game.
 * Protocol (identical to the Flask /ws relay):
 *   server -> {"t":"welcome","id":N,"host":H,"peers":[...]}  right after connect
 *   server -> {"t":"joined","id":N} / {"t":"left","id":N} / {"t":"host","id":N}
 *   any other message from a client is forwarded verbatim to every other client.
 */
@CapacitorPlugin(name = "LanHost")
public class LanHostPlugin extends Plugin {

    private Relay relay;

    static class Relay extends WebSocketServer {
        private final Map<WebSocket, Integer> ids = new ConcurrentHashMap<>();
        private int next = 1;
        private int host = 0;

        Relay(int port) {
            super(new InetSocketAddress(port));
            setReuseAddr(true);
            setConnectionLostTimeout(15);
        }

        @Override
        public synchronized void onOpen(WebSocket conn, ClientHandshake hs) {
            int id = next++;
            if (ids.isEmpty()) host = id;
            TreeSet<Integer> peers = new TreeSet<>(ids.values());
            ids.put(conn, id);
            StringBuilder sb = new StringBuilder();
            sb.append("{\"t\":\"welcome\",\"id\":").append(id).append(",\"host\":").append(host).append(",\"peers\":[");
            boolean first = true;
            for (int p : peers) { if (!first) sb.append(','); sb.append(p); first = false; }
            sb.append("]}");
            conn.send(sb.toString());
            broadcastExcept(conn, "{\"t\":\"joined\",\"id\":" + id + "}");
        }

        @Override
        public synchronized void onClose(WebSocket conn, int code, String reason, boolean remote) {
            Integer id = ids.remove(conn);
            if (id == null) return;
            broadcastExcept(conn, "{\"t\":\"left\",\"id\":" + id + "}");
            if (id == host) {
                host = ids.isEmpty() ? 0 : Collections.min(ids.values());
                if (host != 0) broadcastExcept(conn, "{\"t\":\"host\",\"id\":" + host + "}");
            }
        }

        @Override
        public void onMessage(WebSocket conn, String message) {
            broadcastExcept(conn, message);
        }

        @Override
        public void onError(WebSocket conn, Exception ex) { /* ignore single-connection errors */ }

        @Override
        public void onStart() { }

        private void broadcastExcept(WebSocket except, String msg) {
            for (WebSocket c : ids.keySet()) {
                if (c != except && c.isOpen()) {
                    try { c.send(msg); } catch (Exception ignored) { }
                }
            }
        }
    }

    private JSArray localIps() {
        JSArray arr = new JSArray();
        try {
            Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
            List<String> out = new ArrayList<>();
            while (nis.hasMoreElements()) {
                NetworkInterface ni = nis.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) out.add(a.getHostAddress());
                }
            }
            for (String s : out) arr.put(s);
        } catch (Exception ignored) { }
        return arr;
    }

    @PluginMethod
    public void start(PluginCall call) {
        int port = call.getInt("port", 8765);
        try {
            if (relay != null) { try { relay.stop(500); } catch (Exception ignored) { } relay = null; }
            relay = new Relay(port);
            relay.start();
            JSObject ret = new JSObject();
            ret.put("port", port);
            ret.put("ips", localIps());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not start host: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try { if (relay != null) relay.stop(500); } catch (Exception ignored) { }
        relay = null;
        call.resolve();
    }

    @PluginMethod
    public void ips(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ips", localIps());
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        try { if (relay != null) relay.stop(300); } catch (Exception ignored) { }
    }
}
