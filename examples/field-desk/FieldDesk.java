import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Map;
import java.util.StringJoiner;
import java.util.concurrent.Executors;

/** Fictional work orders. Only this demo owns the schema in schema.sql. */
public final class FieldDesk {
    private static final Map<String, String> FILES = Map.of(
        "/", "index.html", "/app.js", "app.js", "/style.css", "style.css", "/vue.js", "vue.js"
    );
    private static final int PORT = Integer.parseInt(System.getenv("SERVER_PORT"));
    private static final boolean EXPANDED = Files.isRegularFile(Path.of(System.getenv("ODK_WEB_ROOT"), "priority.enabled"));
    private static final String VERSION = System.getenv("ODK_APP_VERSION");
    private static final String LOCAL = "127.0.0.1:" + PORT;

    private static Connection connect() throws SQLException {
        return DriverManager.getConnection(System.getenv("SPRING_DATASOURCE_URL"),
            System.getenv("SPRING_DATASOURCE_USERNAME"), System.getenv("SPRING_DATASOURCE_PASSWORD"));
    }

    private static void reply(HttpExchange exchange, int code, String mime, byte[] body) throws IOException {
        var headers = exchange.getResponseHeaders();
        headers.set("Content-Type", mime + "; charset=utf-8");
        headers.set("Cache-Control", "no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
        exchange.sendResponseHeaders(code, body.length);
        exchange.getResponseBody().write(body);
    }

    private static void json(HttpExchange exchange, int code, String body) throws IOException {
        reply(exchange, code, "application/json", body.getBytes(StandardCharsets.UTF_8));
    }

    private static void listTickets(HttpExchange exchange, Connection db) throws IOException, SQLException {
        var items = new StringJoiner(",", "[", "]");
        try (var query = db.prepareStatement("SELECT id,title,completed" + (EXPANDED ? ",priority" : "") + " FROM tickets ORDER BY id DESC");
             var rows = query.executeQuery()) {
            while (rows.next()) {
                String title = rows.getString("title").replace("\\", "\\\\").replace("\"", "\\\"");
                items.add("{\"id\":" + rows.getInt("id") + ",\"title\":\"" + title
                    + "\",\"completed\":" + rows.getBoolean("completed")
                    + (EXPANDED ? ",\"priority\":" + (rows.getString("priority") != null) : "") + "}");
            }
        }
        json(exchange, 200, items.toString());
    }

    private static void handle(HttpExchange exchange) throws IOException, SQLException {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();
        var headers = exchange.getRequestHeaders();
        if (!LOCAL.equals(headers.getFirst("Host"))) {
            json(exchange, 403, "{}");
            return;
        }
        if ("GET".equals(method) && FILES.containsKey(path)) {
            var file = Path.of(System.getenv("ODK_WEB_ROOT"), FILES.get(path));
            String type = path.equals("/") ? "text/html" : path.endsWith(".css") ? "text/css" : "text/javascript";
            reply(exchange, 200, type, Files.readAllBytes(file));
            return;
        }
        if ("GET".equals(method) && path.equals("/health/ready")) {
            try (var db = connect(); var q = db.prepareStatement(EXPANDED ? "SELECT id,priority FROM tickets LIMIT 1" : "SELECT id FROM tickets LIMIT 1");
                 var rows = q.executeQuery()) {
                rows.next();
                json(exchange, 200, "{\"status\":\"UP\",\"version\":\"" + VERSION + "\"}");
            }
            return;
        }
        if (!path.equals("/api/tickets") && !path.matches("/api/tickets/[0-9]{1,9}")) {
            json(exchange, 404, "{}");
            return;
        }
        if ("GET".equals(method) && path.equals("/api/tickets")) {
            try (var db = connect()) { listTickets(exchange, db); }
            return;
        }
        String origin = headers.getFirst("Origin");
        if (!"POST".equals(method) || !"1".equals(headers.getFirst("X-Field-Desk"))
                || (origin != null && !origin.equals("http://" + LOCAL))) {
            json(exchange, 403, "{}");
            return;
        }
        var bytes = exchange.getRequestBody().readNBytes(401);
        var value = new String(bytes, StandardCharsets.UTF_8).strip();
        if (bytes.length > 400 || value.isBlank() || value.codePointCount(0, value.length()) > 90
                || value.codePoints().anyMatch(Character::isISOControl)) {
            json(exchange, 400, "{}");
            return;
        }
        try (var db = connect()) {
            if (path.equals("/api/tickets")) {
                try (var q = db.prepareStatement(EXPANDED
                        ? "INSERT INTO tickets(title,priority) VALUES (?,'normal')" : "INSERT INTO tickets(title) VALUES (?)")) {
                    q.setString(1, value);
                    q.executeUpdate();
                }
                json(exchange, 201, "{\"created\":true}");
            } else if (value.equals("true") || value.equals("false")) {
                try (var q = db.prepareStatement("UPDATE tickets SET completed=? WHERE id=?")) {
                    q.setBoolean(1, Boolean.parseBoolean(value));
                    q.setInt(2, Integer.parseInt(path.substring(path.lastIndexOf('/') + 1)));
                    json(exchange, q.executeUpdate() == 1 ? 200 : 404, "{}");
                }
            } else {
                json(exchange, 400, "{}");
            }
        }
    }

    public static void main(String[] args) throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", PORT), 16);
        server.createContext("/", exchange -> {
            try (exchange) {
                try { handle(exchange); }
                catch (SQLException ex) {
                    System.err.println("Database error, SQL state " + ex.getSQLState() + ", code " + ex.getErrorCode());
                    json(exchange, 503, "{\"status\":\"DOWN\"}");
                }
            }
        });
        var pool = Executors.newFixedThreadPool(3);
        server.setExecutor(pool);
        server.start();
        String signal = System.getenv("ODK_SHUTDOWN_FILE");
        if (signal != null) {
            var watcher = new Thread(() -> {
                try {
                    while (!Files.exists(Path.of(signal))) Thread.sleep(200);
                    server.stop(6);
                    pool.shutdown();
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
            }, "field-desk-shutdown");
            watcher.setDaemon(true);
            watcher.start();
        }
    }
}
