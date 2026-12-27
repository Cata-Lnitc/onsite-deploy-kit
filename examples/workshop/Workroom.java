package lab;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import jakarta.servlet.http.HttpServletRequest;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
@RestController
public class Workroom {
    public interface Tickets {
        @Select("SELECT COUNT(*) FROM tickets") long count();
        @Insert("INSERT INTO tickets (description) VALUES ('Sample parcel')") void insert();
    }
    private static final AtomicBoolean stopping = new AtomicBoolean();
    private final SqlSessionFactory sessions;
    private final ConfigurableApplicationContext app;

    public Workroom(DataSource ds, ConfigurableApplicationContext context) {
        app = context;
        var config = new Configuration(new Environment("workshop",new JdbcTransactionFactory(),ds));
        config.addMapper(Tickets.class);
        sessions = new SqlSessionFactoryBuilder().build(config);
    }
    public static void main(String[] args) {
        System.setProperty("spring.web.resources.static-locations", Path.of(System.getenv("ODK_WEB_ROOT")).toUri().toString());
        System.setProperty("spring.main.banner-mode","off");
        System.setProperty("server.tomcat.threads.max","8");
        System.setProperty("server.tomcat.threads.min-spare","1");
        SpringApplication.run(Workroom.class,args);
    }
    private void authorize(HttpServletRequest request) {
        String token = System.getenv("ODK_OPS_TOKEN"), supplied = request.getHeader("X-ODK-Ops-Token");
        if (!"127.0.0.1".equals(request.getRemoteAddr()) || token == null || token.length() < 32 || supplied == null ||
            !MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),supplied.getBytes(StandardCharsets.UTF_8))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }
    private Map<String,Object> status() {
        return Map.of("status",stopping.get() ? "DRAINING" : "UP","instance",System.getenv("ODK_OPS_INSTANCE"));
    }
    @GetMapping("/api/v1/ops/live")
    public Map<String,Object> live(HttpServletRequest request) { authorize(request); return status(); }
    @GetMapping("/api/v1/ops/ready")
    public Map<String,Object> ready(HttpServletRequest request) throws Exception {
        authorize(request);
        summary();
        Path probe = Path.of(System.getenv("ODK_OPS_PROBE"));
        if (Files.getFileStore(probe).getUsableSpace() < 128L * 1024 * 1024) throw new IllegalStateException();
        Files.delete(Files.createTempFile(probe,"probe-",".txt"));
        return status();
    }
    @PostMapping("/api/v1/ops/stop")
    public ResponseEntity<Void> stop(HttpServletRequest request) {
        authorize(request);
        if (stopping.compareAndSet(false,true)) new Thread(() -> {
            try { Thread.sleep(350); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            app.close();
        }).start();
        return ResponseEntity.accepted().build();
    }
    @GetMapping("/api/tickets")
    public Map<String,Object> summary() {
        try (var session = sessions.openSession()) {
            return Map.of("count",session.getMapper(Tickets.class).count(),"version",System.getenv("ODK_APP_VERSION"));
        }
    }
    @PostMapping(value="/api/tickets",headers="X-Workshop-Action=add")
    public Map<String,Object> add() {
        if (stopping.get()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        try (var session = sessions.openSession()) {
            session.getMapper(Tickets.class).insert();
            session.commit();
        }
        return summary();
    }
}
